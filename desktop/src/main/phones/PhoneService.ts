import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { once } from 'node:events';
import { pipeline, Transform } from 'node:stream';
import { IDLE_TIMEOUT_MS, MAX_NAME_LENGTH, REQUEST_TIMEOUT_MS } from '@shared/constants';
import type {
  PhoneAddress,
  PhoneOfferFile,
  PhonePending,
  PhoneQr,
  PhoneReceivedFile,
  PhonesState,
  TransferProgress,
} from '@shared/types';
import { isNoSpace, noSpaceMessage, sanitizeSegment, SPACE_MARGIN, type ReceiveStore } from '../storage';
import { SelectionStore } from '../selection';
import { TypedEmitter } from '../transport/typed-emitter';
import { Tracker } from '../transport/progress';
import { readJson, sendJson } from '../transport/http-util';
import { buildPage } from './page';
import { TOUCH_ICON_PNG } from './touch-icon';
import { buildQr } from '../qr';

// Voir docs/protocole.md, section « Mode Téléphones (web) ».

export interface PhoneServiceEvents {
  /** L'état affiché par le PC a changé. */
  change: () => void;
  /** Un téléphone demande à se connecter (pour la notification système). */
  request: (p: PhonePending) => void;
  /** Progression d'une réception depuis un téléphone (même forme que les réceptions PC). */
  transfer: (t: TransferProgress) => void;
}

interface Session {
  id: string;
  token: string;
  name: string;
  ip: string;
  since: number;
  lastSeen: number;
  sse: Set<http.ServerResponse>;
}

interface Pending {
  id: string;
  name: string;
  ip: string;
  agent: string;
  res: http.ServerResponse;
  timer: NodeJS.Timeout;
  expiresAt: number;
}

type DlState = { state: 'downloading' | 'done' | 'failed'; bytes: number };

interface Offer {
  id: string;
  name: string;
  size: number;
  folder?: string;
  absPath: string;
  to: Set<string> | null; // null = tous
  status: Map<string, DlState>;
}

interface Received {
  id: string;
  name: string;
  size: number;
  absPath: string;
  fromId: string;
  fromName: string;
  at: number;
  relay: boolean;
  status: Map<string, DlState>;
}

interface Batch {
  id: string;
  sessionId: string;
  tracker: Tracker;
  count: number;
  done: number;
  cancelled: boolean;
  active: Set<http.IncomingMessage>;
}

const MAX_SESSIONS = 40;
const MAX_PENDING = 8;
const MAX_RECEIVED = 300;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
// eslint-disable-next-line no-control-regex
const CTRL_RE = /[\u0000-\u001f\u007f]/g;
const VIRTUAL_IF =
  /(vmware|virtualbox|vbox|vethernet|hyper-v|wsl|docker|loopback|bluetooth|tailscale|zerotier|npcap|\btap\b|\btun\b|utun|awdl|llw|bridge|veth)/i;

const rid = (bytes = 9): string => crypto.randomBytes(bytes).toString('base64url');

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function cleanName(raw: unknown): string {
  return String(raw ?? '').replace(CTRL_RE, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
}

function counting(onBytes: (n: number) => void, max: number): Transform {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _e, cb) {
      total += chunk.length;
      if (total > max) return cb(new Error('Trop de données reçues'));
      onBytes(chunk.length);
      cb(null, chunk);
    },
  });
}

interface Iface {
  label: string;
  address: string;
  rank: number;
}

function listPhoneInterfaces(): Iface[] {
  const all: Iface[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list ?? []) {
      if (i.family !== 'IPv4' || i.internal || i.address.startsWith('169.254.')) continue;
      const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address);
      const wifi = /(wi-?fi|wlan|wireless|airport|^en0$)/i.test(name);
      const virt = VIRTUAL_IF.test(name);
      all.push({ label: name, address: i.address, rank: (priv ? 0 : 10) + (wifi ? 0 : 1) + (virt ? 20 : 0) });
    }
  }
  const real = all.filter((a) => a.rank < 20);
  return (real.length ? real : all).sort((a, b) => a.rank - b.rank);
}

function asciiFallback(name: string): string {
  return name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\%;]/g, '_');
}

export interface PhoneServiceOptions {
  store: ReceiveStore;
  getPcName: () => string;
  /** Port souhaité (défaut 8080), puis 8081, 8082, puis un port libre. */
  port?: number;
  /** Réseau FlowDrop créé par ce PC (null s'il n'existe pas). Les téléphones qui s'y trouvent reçoivent son nom et son mot de passe. */
  getNetwork?: () => { ssid: string; password: string; address: string | null; subnet: string } | null;
}

export class PhoneService extends TypedEmitter<PhoneServiceEvents> {
  readonly stage = new SelectionStore();

  private server: http.Server | null = null;
  private port = 0;
  private token = '';
  private pin = '';
  private enabled = false;
  private lastError: string | undefined;
  private relay = true;

  private sessions = new Map<string, Session>();
  private byToken = new Map<string, Session>();
  private pending = new Map<string, Pending>();
  private offers = new Map<string, Offer>();
  private received = new Map<string, Received>();
  private batches = new Map<string, Batch>();

  private failsByIp = new Map<string, { n: number; until: number }>();
  private failsTotal = 0;
  private heartbeat: NodeJS.Timeout | null = null;
  private pushTimer: NodeJS.Timeout | null = null;
  private progTimer: NodeJS.Timeout | null = null;
  private qrCache = new Map<string, PhoneQr>();
  private ifCache: { at: number; list: Iface[] } = { at: 0, list: [] };

  constructor(private readonly opts: PhoneServiceOptions) {
    super();
  }

  // ───────────────────────── cycle de vie ─────────────────────────

  get isEnabled(): boolean {
    return this.enabled;
  }

  async start(): Promise<void> {
    if (this.enabled) return;
    this.lastError = undefined;
    // Jeton et code neufs à chaque lancement du mode : les anciens QR codes cessent de marcher.
    this.token = crypto.randomBytes(18).toString('base64url');
    this.pin = String(crypto.randomInt(0, 10000)).padStart(4, '0');
    this.failsTotal = 0;
    this.failsByIp.clear();
    this.qrCache.clear();

    const server = http.createServer((req, res) => {
      this.route(req, res).catch(() => sendJson(res, 500, { error: 'internal' }));
    });
    server.requestTimeout = 0; // gros fichiers : pas de durée maximale, seulement l'inactivité
    server.timeout = 0;
    server.headersTimeout = 20_000;
    server.keepAliveTimeout = 5000;

    const wanted = this.opts.port ?? 8080;
    const candidates = wanted === 0 ? [0] : [wanted, wanted + 1, wanted + 2, 0];
    let ok = false;
    for (const p of candidates) {
      ok = await new Promise<boolean>((resolve) => {
        const onErr = (): void => resolve(false);
        server.once('error', onErr);
        server.listen(p, '0.0.0.0', () => {
          server.off('error', onErr);
          resolve(true);
        });
      });
      if (ok) break;
    }
    if (!ok) {
      this.lastError = 'Impossible d’ouvrir un port réseau pour le mode Téléphones.';
      this.emit('change');
      return;
    }
    this.port = (server.address() as { port: number }).port;
    this.server = server;
    this.enabled = true;
    // Uniquement avec FLOWDROP_DEBUG=1 (tests) : le jeton du QR code est affiché dans la console.
    if (process.env.FLOWDROP_DEBUG === '1') console.log(`[flowdrop] phones port=${this.port} pin=${this.pin} token=${this.token}`);
    this.heartbeat = setInterval(() => {
      for (const s of this.sessions.values()) for (const r of s.sse) r.write(': ping\n\n');
    }, 15_000);
    this.emit('change');
  }

  async stop(): Promise<void> {
    if (!this.enabled && !this.server) return;
    this.enabled = false;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    for (const p of [...this.pending.values()]) this.decidePending(p, false, 'closed');
    for (const b of [...this.batches.values()]) this.cancelBatch(b.id, true);
    for (const s of [...this.sessions.values()]) this.dropSession(s, 'bye');
    this.offers.clear();
    this.received.clear();
    this.batches.clear();
    this.stage.clear();
    this.token = '';
    this.pin = '';
    const srv = this.server;
    this.server = null;
    if (srv) {
      srv.closeAllConnections();
      await new Promise<void>((r) => srv.close(() => r()));
    }
    this.emit('change');
  }

  // ───────────────────────── état pour l'interface du PC ─────────────────────────

  /** Redessine la liste des adresses tout de suite (le Wi-Fi FlowDrop vient d'apparaître ou de disparaître). */
  refreshInterfaces(): void {
    this.ifCache = { at: 0, list: [] };
    this.emit('change');
  }

  /** Ferme les sessions des téléphones qui étaient sur un réseau qui vient de disparaître. */
  dropSubnet(prefix: string): void {
    let any = false;
    for (const s of [...this.sessions.values()]) {
      if (s.ip.startsWith(prefix)) {
        this.dropSession(s, 'bye');
        any = true;
      }
    }
    for (const p of [...this.pending.values()]) if (p.ip.startsWith(prefix)) this.decidePending(p, false, 'closed');
    if (any) this.changed();
  }

  /** Nom et mot de passe du réseau FlowDrop, seulement pour un appareil qui s'y trouve déjà. */
  private netFor(ip: string): { ssid: string; pass: string } | null {
    const n = this.opts.getNetwork?.();
    return n && ip.startsWith(n.subnet) ? { ssid: n.ssid, pass: n.password } : null;
  }

  private interfaces(): Iface[] {
    const net = this.opts.getNetwork?.();
    if (net && net.address) return [{ label: 'FlowDrop', address: net.address, rank: 0 }];
    const now = Date.now();
    if (now - this.ifCache.at > 3000) this.ifCache = { at: now, list: listPhoneInterfaces() };
    return this.ifCache.list;
  }

  private qrFor(url: string): PhoneQr {
    let q = this.qrCache.get(url);
    if (!q) {
      q = buildQr(`${url}/?t=${this.token}`);
      this.qrCache.set(url, q);
    }
    return q;
  }

  private status(map: Map<string, DlState>, size: number): { sessionId: string; state: 'downloading' | 'done' | 'failed'; pct: number }[] {
    return [...map].map(([sessionId, s]) => ({
      sessionId,
      state: s.state,
      pct: s.state === 'done' ? 100 : size > 0 ? Math.min(99, Math.round((s.bytes / size) * 100)) : 0,
    }));
  }

  getState(): PhonesState {
    const urls: PhoneAddress[] = this.enabled
      ? this.interfaces().map((i) => {
          const url = `http://${i.address}:${this.port}`;
          return { label: i.label, url, qr: this.qrFor(url) };
        })
      : [];
    const offers: PhoneOfferFile[] = [...this.offers.values()].map((o) => ({
      id: o.id,
      name: o.name,
      size: o.size,
      folder: o.folder,
      to: o.to === null ? 'all' : [...o.to],
      status: this.status(o.status, o.size),
    }));
    const received: PhoneReceivedFile[] = [...this.received.values()]
      .map((r) => ({
        id: r.id,
        name: r.name,
        size: r.size,
        fromId: r.fromId,
        fromName: r.fromName,
        at: r.at,
        relay: r.relay,
        status: this.status(r.status, r.size),
      }))
      .reverse();
    return {
      enabled: this.enabled,
      port: this.port,
      urls,
      pin: this.pin,
      sessions: [...this.sessions.values()].map((s) => ({
        id: s.id,
        name: s.name,
        ip: s.ip,
        since: s.since,
        online: s.sse.size > 0,
      })),
      pending: [...this.pending.values()].map((p) => ({
        id: p.id,
        name: p.name,
        ip: p.ip,
        agent: p.agent,
        expiresAt: p.expiresAt,
      })),
      offers,
      received,
      relay: this.relay,
      stage: this.stage.list(),
      error: this.lastError,
    };
  }

  private changed(): void {
    this.emit('change');
    this.broadcast();
  }

  /** Progression d'un téléchargement ou d'une réception : fréquence limitée. */
  private progressed(): void {
    if (this.progTimer) return;
    this.progTimer = setTimeout(() => {
      this.progTimer = null;
      this.emit('change');
      this.broadcast();
    }, 350);
  }

  // ───────────────────────── actions du PC ─────────────────────────

  respond(id: string, accept: boolean): void {
    const p = this.pending.get(id);
    if (p) this.decidePending(p, accept, accept ? 'ok' : 'declined');
  }

  kick(sessionId: string): void {
    const s = this.sessions.get(sessionId);
    if (s) this.dropSession(s, 'removed');
    this.changed();
  }

  newPin(): void {
    if (!this.enabled) return;
    this.pin = String(crypto.randomInt(0, 10000)).padStart(4, '0');
    this.failsTotal = 0;
    this.emit('change');
  }

  setRelay(on: boolean): void {
    this.relay = on;
    this.changed();
  }

  setFileRelay(fileId: string, on: boolean): void {
    const r = this.received.get(fileId);
    if (r) {
      r.relay = on;
      this.changed();
    }
  }

  offer(to: 'all' | string[]): { ok: boolean; error?: string } {
    if (!this.enabled) return { ok: false, error: 'Le mode Téléphones est désactivé' };
    const files = this.stage.flatten();
    if (files.length === 0) return { ok: false, error: 'Aucun fichier choisi' };
    let target: Set<string> | null = null;
    if (to !== 'all') {
      target = new Set(to.filter((id) => this.sessions.has(id)));
      if (target.size === 0) return { ok: false, error: 'Choisis au moins un téléphone' };
    }
    for (const f of files) {
      const id = rid();
      const parts = f.relPath.split('/');
      this.offers.set(id, {
        id,
        name: sanitizeSegment(f.name),
        size: f.size,
        folder: parts.length > 1 ? parts[0] : undefined,
        absPath: f.absPath,
        to: target ? new Set(target) : null,
        status: new Map(),
      });
    }
    this.stage.clear();
    this.changed();
    return { ok: true };
  }

  removeOffer(fileId: string): void {
    if (this.offers.delete(fileId)) this.changed();
  }

  /** Annule la réception en cours depuis un téléphone (action du PC). */
  cancelBatch(id: string, silent = false): boolean {
    const b = this.batches.get(id);
    if (!b || b.tracker.isFinal) return false;
    b.cancelled = true;
    const s = this.sessions.get(b.sessionId);
    if (s) this.sendEvent(s, 'cancel', { batch: id });
    b.tracker.set('cancelled', { by: 'me' });
    const reqs = [...b.active];
    setTimeout(() => reqs.forEach((r) => r.socket?.destroy()), silent ? 0 : 150);
    return true;
  }

  // ───────────────────────── sessions ─────────────────────────

  private dropSession(s: Session, why: 'removed' | 'bye'): void {
    this.sendEvent(s, why, {});
    for (const r of s.sse) r.end();
    s.sse.clear();
    this.sessions.delete(s.id);
    this.byToken.delete(s.token);
    for (const b of this.batches.values()) if (b.sessionId === s.id) this.cancelBatch(b.id, true);
    for (const o of this.offers.values()) {
      o.status.delete(s.id);
      o.to?.delete(s.id);
    }
    // Une offre destinée à des téléphones précis qui sont tous partis n'a plus de sens.
    for (const [id, o] of this.offers) if (o.to && o.to.size === 0) this.offers.delete(id);
  }

  private decidePending(p: Pending, accept: boolean, reason: string): void {
    if (!this.pending.delete(p.id)) return;
    clearTimeout(p.timer);
    if (!accept) {
      sendJson(p.res, 200, { accepted: false, reason });
      this.emit('change');
      return;
    }
    const s: Session = {
      id: p.id,
      token: crypto.randomBytes(24).toString('base64url'),
      name: p.name,
      ip: p.ip,
      since: Date.now(),
      lastSeen: Date.now(),
      sse: new Set(),
    };
    this.sessions.set(s.id, s);
    this.byToken.set(s.token, s);
    if (!p.res.headersSent) {
      const body = Buffer.from(
        JSON.stringify({ accepted: true, session: s.token, id: s.id, name: s.name, pc: this.opts.getPcName(), net: this.netFor(s.ip) }),
      );
      p.res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
        'Set-Cookie': `fd_session=${s.token}; Path=/; HttpOnly; SameSite=Strict`,
      });
      p.res.end(body);
    }
    this.changed();
  }

  // ───────────────────────── serveur HTTP ─────────────────────────

  private auth(req: http.IncomingMessage): Session | null {
    let tok = String(req.headers['x-flowdrop-session'] ?? '');
    // Les requêtes qui modifient quelque chose n'acceptent QUE l'en-tête (pas le cookie) : pas de CSRF.
    if (!tok && (req.method === 'GET' || req.method === 'HEAD')) {
      const m = /(?:^|;\s*)fd_session=([A-Za-z0-9_-]+)/.exec(String(req.headers.cookie ?? ''));
      tok = m ? m[1] : '';
    }
    if (!tok || tok.length > 128) return null;
    return this.byToken.get(tok) ?? null;
  }

  private async route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://x');
    const p = url.pathname;
    const method = req.method ?? 'GET';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

    if (!this.enabled) return sendJson(res, 503, { error: 'off' });

    // Seules routes sans session : la page d'accueil et la demande de connexion.
    if (method === 'GET' && (p === '/' || p === '/index.html')) return this.servePage(req, res);
    if (method === 'GET' && (p === '/apple-touch-icon.png' || p === '/apple-touch-icon-precomposed.png')) {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': TOUCH_ICON_PNG.length, 'Cache-Control': 'max-age=86400' });
      return void res.end(TOUCH_ICON_PNG);
    }
    if (method === 'POST' && p === '/api/join') return this.handleJoin(req, res);

    // Une requête qui modifie quelque chose doit venir de la page elle-même.
    if (method !== 'GET' && method !== 'HEAD') {
      const origin = req.headers.origin;
      if (origin) {
        let host = '';
        try {
          host = new URL(String(origin)).host;
        } catch {
          /* origine illisible */
        }
        if (host !== req.headers.host) return sendJson(res, 403, { error: 'origin' });
      }
    }

    const sess = this.auth(req);
    if (!sess) return sendJson(res, 401, { error: 'unauthorized' });
    sess.lastSeen = Date.now();

    if (method === 'GET' && p === '/api/me') {
      return sendJson(res, 200, { id: sess.id, name: sess.name, pc: this.opts.getPcName(), net: this.netFor(sess.ip) });
    }
    if (method === 'GET' && p === '/api/events') return this.handleEvents(req, res, sess);
    if (method === 'GET' && p.startsWith('/api/dl/')) return this.handleDownload(req, res, sess, p.slice(8));
    if (method === 'PUT' && p === '/api/upload') return this.handleUpload(req, res, sess, url);
    if (method === 'POST' && p === '/api/leave') {
      sendJson(res, 200, { ok: true });
      this.dropSession(sess, 'bye');
      this.changed();
      return;
    }
    sendJson(res, 404, { error: 'not-found' });
  }

  private servePage(req: http.IncomingMessage, res: http.ServerResponse): void {
    // Le nom du réseau FlowDrop (public, c'est un SSID diffusé) n'est donné qu'à un appareil arrivé par l'adresse de ce réseau.
    const net = this.opts.getNetwork?.();
    const local = (req.socket.localAddress ?? '').replace(/^::ffff:/, '');
    const page = buildPage(this.opts.getPcName(), net && local.startsWith(net.subnet) ? net.ssid : '');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': page.bytes.length,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': page.csp,
    });
    res.end(page.bytes);
  }

  // ───────────────────────── connexion ─────────────────────────

  private async handleJoin(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
    const now = Date.now();
    const fail = this.failsByIp.get(ip);
    if (fail && fail.until > now) return sendJson(res, 429, { error: 'too-many' });

    let body: any;
    try {
      body = await readJson(req, 4096);
    } catch {
      return sendJson(res, 400, { error: 'bad-request' });
    }
    const name = cleanName(body?.name);
    if (!name) return sendJson(res, 400, { error: 'bad-name' });

    const tokenOk = typeof body?.token === 'string' && this.token !== '' && safeEqual(body.token, this.token);
    const codeOk = typeof body?.code === 'string' && this.pin !== '' && safeEqual(body.code, this.pin);
    if (!tokenOk && !codeOk) {
      const f = this.failsByIp.get(ip) ?? { n: 0, until: 0 };
      f.n++;
      if (f.n >= 5) {
        f.until = now + 60_000;
        f.n = 0;
      }
      this.failsByIp.set(ip, f);
      // Trop d'essais au total : on change le code, il faut le relire sur l'écran du PC.
      if (++this.failsTotal >= 30) this.newPin();
      return sendJson(res, 403, { error: 'invalid' });
    }
    if (this.sessions.size >= MAX_SESSIONS || this.pending.size >= MAX_PENDING) {
      return sendJson(res, 429, { error: 'busy' });
    }

    const id = rid(6);
    const expiresAt = now + REQUEST_TIMEOUT_MS;
    const pend: Pending = {
      id,
      name,
      ip,
      agent: /iPhone|iPad/.test(String(req.headers['user-agent'] ?? '')) ? 'iPhone · Safari' : 'Téléphone · navigateur',
      res,
      expiresAt,
      timer: setTimeout(() => this.decidePending(pend, false, 'timeout'), REQUEST_TIMEOUT_MS),
    };
    this.pending.set(id, pend);
    // Le téléphone a fermé la page ou annulé pendant l'attente.
    res.on('close', () => {
      if (this.pending.has(id) && !res.writableEnded) {
        clearTimeout(pend.timer);
        this.pending.delete(id);
        this.emit('change');
      }
    });
    this.emit('change');
    this.emit('request', { id, name, ip, agent: pend.agent, expiresAt });
  }

  // ───────────────────────── flux d'événements (SSE) ─────────────────────────

  private snapshot(s: Session): unknown {
    const view = (st: Map<string, DlState>, size: number): { state: string; pct: number } => {
      const d = st.get(s.id);
      if (!d) return { state: 'none', pct: 0 };
      return { state: d.state, pct: d.state === 'done' ? 100 : size > 0 ? Math.min(99, Math.round((d.bytes / size) * 100)) : 0 };
    };
    const pcFiles = [...this.offers.values()]
      .filter((o) => o.to === null || o.to.has(s.id))
      .map((o) => ({ id: o.id, name: o.name, size: o.size, folder: o.folder, ...view(o.status, o.size) }))
      .reverse();
    const others = this.relay
      ? [...this.received.values()]
          .filter((r) => r.relay && r.fromId !== s.id)
          .map((r) => ({ id: r.id, name: r.name, size: r.size, from: r.fromName, fromId: r.fromId, ...view(r.status, r.size) }))
          .reverse()
      : [];
    return { pc: this.opts.getPcName(), me: { id: s.id, name: s.name }, relay: this.relay, net: this.netFor(s.ip), pcFiles, others };
  }

  private sendEvent(s: Session, event: string, data: unknown): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const r of s.sse) r.write(payload);
  }

  private broadcast(): void {
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      for (const s of this.sessions.values()) if (s.sse.size) this.sendEvent(s, 'state', this.snapshot(s));
    }, 60);
  }

  private handleEvents(req: http.IncomingMessage, res: http.ServerResponse, s: Session): void {
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    s.sse.add(res);
    res.on('close', () => {
      s.sse.delete(res);
      this.emit('change');
    });
    res.write(`event: state\ndata: ${JSON.stringify(this.snapshot(s))}\n\n`);
    this.emit('change');
  }

  // ───────────────────────── téléchargement (PC ou relais -> téléphone) ─────────────────────────

  private handleDownload(req: http.IncomingMessage, res: http.ServerResponse, s: Session, rawId: string): void {
    // Identifiant opaque uniquement : jamais de chemin fourni par le client.
    const id = ID_RE.test(rawId) ? rawId : '';
    let entry: { name: string; size: number; absPath: string; status: Map<string, DlState> } | undefined;
    const o = id ? this.offers.get(id) : undefined;
    if (o && (o.to === null || o.to.has(s.id))) entry = o;
    else {
      const r = id ? this.received.get(id) : undefined;
      if (r && this.relay && r.relay && r.fromId !== s.id) entry = r;
    }
    if (!entry) return sendJson(res, 404, { error: 'unknown-file' });
    const file = entry;

    fs.promises
      .stat(file.absPath)
      .then((st) => {
        if (!st.isFile() || st.size !== file.size) return sendJson(res, 410, { error: 'changed' });
        let start = 0;
        let end = st.size - 1;
        let status = 200;
        const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
        if (range && (range[1] !== '' || range[2] !== '')) {
          if (range[1] === '') {
            start = Math.max(0, st.size - Number(range[2]));
          } else {
            start = Number(range[1]);
            if (range[2] !== '') end = Math.min(end, Number(range[2]));
          }
          if (!(start <= end) || start >= st.size) {
            res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
            return void res.end();
          }
          status = 206;
        }
        const len = st.size === 0 ? 0 : end - start + 1;
        const headers: http.OutgoingHttpHeaders = {
          'Content-Type': 'application/octet-stream',
          'Content-Length': len,
          'Content-Disposition': `attachment; filename="${asciiFallback(file.name)}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
        };
        if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
        res.writeHead(status, headers);
        if (len === 0) {
          file.status.set(s.id, { state: 'done', bytes: 0 });
          res.end();
          return this.changed();
        }
        const prev = file.status.get(s.id);
        if (!prev || prev.state !== 'done') file.status.set(s.id, { state: 'downloading', bytes: start });
        this.changed();
        let sent = start;
        pipeline(
          fs.createReadStream(file.absPath, { start, end }),
          counting((n) => {
            sent += n;
            const cur = file.status.get(s.id);
            if (cur && cur.state === 'downloading') cur.bytes = sent;
            this.progressed();
          }, len),
          res,
          (err) => {
            const cur = file.status.get(s.id);
            if (!err && sent >= st.size) file.status.set(s.id, { state: 'done', bytes: st.size });
            // Coupé avant la fin : souvent le téléphone n'a plus de place. On le signale des deux côtés.
            else if (cur && cur.state === 'downloading') file.status.set(s.id, { state: 'failed', bytes: sent });
            this.changed();
          },
        );
      })
      .catch(() => sendJson(res, 410, { error: 'gone' }));
  }

  // ───────────────────────── envoi (téléphone -> PC) ─────────────────────────

  private handleUpload(req: http.IncomingMessage, res: http.ServerResponse, s: Session, url: URL): void {
    const len = Number(req.headers['content-length']);
    if (!Number.isSafeInteger(len) || len < 0) return sendJson(res, 411, { error: 'length-required' });

    // Seul un NOM est accepté du téléphone, jamais un chemin : tout ce qui précède / ou \ est ignoré.
    let raw = '';
    try {
      raw = decodeURIComponent(url.searchParams.get('name') ?? '');
    } catch {
      /* nom illisible */
    }
    const last = raw.split(/[\\/]+/).filter((x) => x !== '' && x !== '.' && x !== '..').pop() ?? '';
    const name = sanitizeSegment(last || 'fichier');

    const batchId = String(req.headers['x-fd-batch'] ?? '');
    const bid = ID_RE.test(batchId) && batchId.length >= 6 ? batchId : rid(8);
    const count = Math.min(10_000, Math.max(1, Number(req.headers['x-fd-batch-count']) || 1));
    const bytes = Number(req.headers['x-fd-batch-bytes']);
    const batchBytes = Number.isSafeInteger(bytes) && bytes >= len ? bytes : len;

    const existing = this.batches.get(bid);
    if (existing && existing.sessionId !== s.id) return sendJson(res, 403, { error: 'batch' });
    if (existing?.cancelled || existing?.tracker.isFinal) return sendJson(res, 410, { cancelled: true });

    void (async () => {
      const free = await this.opts.store.freeSpace();
      if (free !== null && free < len + SPACE_MARGIN) {
        req.resume();
        // Le PC voit lui aussi pourquoi l'envoi du téléphone n'arrive pas.
        if (!this.batches.get(bid)?.tracker.isFinal) {
          const t = new Tracker(bid, 'receive', { id: s.id, name: s.name, device: 'phone' }, batchBytes, count, (x) => this.emit('transfer', x), 'transferring');
          t.set('failed', { message: noSpaceMessage(len, free) });
        }
        return sendJson(res, 507, { error: 'no-space', need: len, free: Math.max(0, free - SPACE_MARGIN) });
      }
      let plan;
      try {
        plan = this.opts.store.plan([{ id: '0', name, size: len, relPath: name }]);
      } catch {
        return sendJson(res, 400, { error: 'bad-name' });
      }
      let b = this.batches.get(bid);
      if (!b) {
        b = {
          id: bid,
          sessionId: s.id,
          count,
          done: 0,
          cancelled: false,
          active: new Set<http.IncomingMessage>(),
          tracker: new Tracker(
            bid,
            'receive',
            { id: s.id, name: s.name, device: 'phone' },
            batchBytes,
            count,
            (t) => this.emit('transfer', t),
            'transferring',
          ),
        };
        this.batches.set(bid, b);
      }
      const batch = b;
      batch.active.add(req);
      batch.tracker.current(name);
      const ws = plan.open('0');
      req.setTimeout(IDLE_TIMEOUT_MS, () => req.destroy(new Error('idle')));
      pipeline(
        req,
        counting((n) => batch.tracker.add(n), len),
        ws,
        (err) => {
          void (async () => {
            batch.active.delete(req);
            if (!ws.closed) await once(ws, 'close').catch(() => {});
            if (err && isNoSpace(err) && !batch.cancelled) {
              // Disque plein en cours de route : on le dit au PC et au téléphone.
              plan.discardPartial('0');
              plan.cleanup();
              batch.cancelled = true;
              batch.tracker.set('failed', { message: noSpaceMessage() });
              this.forgetBatch(batch);
              this.sendEvent(s, 'fail', { batch: batch.id, reason: 'no-space' });
              if (!res.headersSent) sendJson(res, 507, { error: 'no-space' });
              return;
            }
            if (err || !req.complete || batch.cancelled || !this.enabled) {
              plan.discardPartial('0');
              plan.cleanup();
              if (!batch.cancelled && !batch.tracker.isFinal) {
                batch.cancelled = true;
                batch.tracker.set('cancelled', { by: 'peer' });
                this.forgetBatch(batch);
              }
              return;
            }
            let finalPath: string;
            try {
              finalPath = plan.commit('0');
            } catch (e) {
              plan.discardPartial('0');
              batch.cancelled = true;
              const full = isNoSpace(e);
              batch.tracker.set('failed', { message: full ? noSpaceMessage() : "Impossible d'écrire le fichier" });
              this.forgetBatch(batch);
              return sendJson(res, full ? 507 : 500, { error: full ? 'no-space' : 'write-failed' });
            }
            const fid = rid();
            const finalName = finalPath.split(/[\\/]/).pop() ?? name;
            this.received.set(fid, {
              id: fid,
              name: finalName,
              size: len,
              absPath: finalPath,
              fromId: s.id,
              fromName: s.name,
              at: Date.now(),
              relay: true,
              status: new Map(),
            });
            if (this.received.size > MAX_RECEIVED) this.received.delete(this.received.keys().next().value as string);
            batch.done++;
            batch.tracker.fileDone();
            if (batch.done >= batch.count) {
              batch.tracker.set('done');
              this.forgetBatch(batch);
            }
            sendJson(res, 200, { ok: true, id: fid, name: finalName });
            this.changed();
          })();
        },
      );
    })();
  }

  private forgetBatch(b: Batch): void {
    setTimeout(() => this.batches.delete(b.id), 60_000).unref();
  }
}
