import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { once } from 'node:events';
import { pipeline, Transform } from 'node:stream';
import {
  API_PREFIX,
  DEFAULT_TCP_PORT,
  DEFAULT_UDP_PORT,
  IDLE_TIMEOUT_MS,
  MAX_FILES_PER_TRANSFER,
  PROTOCOL_VERSION,
  REQUEST_TIMEOUT_MS,
} from '@shared/constants';
import type {
  DeviceType,
  FileMeta,
  IncomingItem,
  Peer,
  PeerInfo,
  SharedListing,
  ShareStats,
  TransportStatus,
} from '@shared/types';
import { isNoSpace, noSpaceMessage, SPACE_MARGIN, type ReceivePlan, type ReceiveStore } from '../storage';
import { Discovery } from './discovery';
import { readJson, requestJson, sendJson } from './http-util';
import { getNetworkName, listInterfaces } from './netinfo';
import { Tracker } from './progress';
import type { OutgoingFile, OutgoingHandle, Transport, TransportEvents } from './Transport';
import { TypedEmitter } from './typed-emitter';

export interface LanTransportOptions {
  /** Port TCP voulu (0 = automatique). Défaut : 47821, avec repli automatique si occupé. */
  tcpPort?: number;
  udpPort?: number;
  device?: DeviceType;
  initialName: string;
  store: ReceiveStore;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TID_RE = /^[A-Za-z0-9_-]{8,64}$/;
// eslint-disable-next-line no-control-regex
const CTRL_RE = /[\u0000-\u001f\u007f]/g;

function rid(bytes = 8): string {
  return crypto.randomBytes(bytes).toString('hex');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function countingTransform(onBytes: (n: number) => void, max: number): Transform {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      total += chunk.length;
      if (total > max) return cb(new Error('Trop de données reçues'));
      onBytes(chunk.length);
      cb(null, chunk);
    },
  });
}

/** Résumé "par racine" (fichier ou dossier de premier niveau) pour l'écran de demande. */
function summarize(files: FileMeta[]): { items: IncomingItem[]; hidden: number } {
  const map = new Map<string, IncomingItem>();
  for (const f of files) {
    const parts = f.relPath.split(/[\\/]+/).filter(Boolean);
    const top = parts[0] ?? f.name;
    const isFolder = parts.length > 1;
    const it = map.get(top) ?? { name: top.slice(0, 120), size: 0, isFolder, fileCount: 0 };
    it.size += f.size;
    it.fileCount++;
    map.set(top, it);
  }
  const all = [...map.values()];
  return { items: all.slice(0, 60), hidden: Math.max(0, all.length - 60) };
}

/** Valide la liste de fichiers venant du réseau (demande ou partage). */
function validateFiles(raw: unknown): FileMeta[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_FILES_PER_TRANSFER) return null;
  const seen = new Set<string>();
  const out: FileMeta[] = [];
  let total = 0;
  for (const f of raw) {
    if (!f || typeof f !== 'object') return null;
    const { id, name, size, relPath } = f as Record<string, unknown>;
    if (typeof id !== 'string' || !ID_RE.test(id) || seen.has(id)) return null;
    if (typeof name !== 'string' || name.length === 0 || name.length > 255) return null;
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return null;
    if (typeof relPath !== 'string' || relPath.length === 0 || relPath.length > 2048) return null;
    total += size;
    if (!Number.isSafeInteger(total)) return null;
    seen.add(id);
    out.push({ id, name, size, relPath });
  }
  return out;
}

interface Incoming {
  id: string;
  peer: PeerInfo;
  ip: string;
  files: FileMeta[];
  total: number;
  state: 'pending' | 'active' | 'done' | 'cancelled' | 'failed' | 'declined';
  failReason?: 'no-space';
  res: http.ServerResponse | null;
  timer: NodeJS.Timeout | null;
  token: string;
  plan: ReceivePlan | null;
  tracker: Tracker | null;
  doneIds: Set<string>;
  active: { req: http.IncomingMessage; res: http.ServerResponse; fid: string } | null;
  lastActivity: number;
  watchdog: NodeJS.Timeout | null;
}

interface ShareEntry {
  id: string;
  meta: FileMeta;
  absPath: string;
}

class PeerCancelled extends Error {}

export class LanTransport extends TypedEmitter<TransportEvents> implements Transport {
  readonly kind = 'lan' as const;

  readonly selfId = rid(12);
  private name: string;
  private server: http.Server | null = null;
  private discovery: Discovery | null = null;
  private tcpPort = 0;
  private status: TransportStatus = { online: false, networkName: null };
  private statusTimer: NodeJS.Timeout | null = null;
  private incoming = new Map<string, Incoming>();
  private jobs = new Map<string, { cancel: () => void }>();

  // Partage
  private share = new Map<string, ShareEntry>();
  private sharePathToId = new Map<string, string>();
  private shareRev = 0;
  private shareDownloads = 0;
  private shareRecent: { peerName: string; fileName: string }[] = [];

  get receiveStore(): ReceiveStore {
    return this.opts.store;
  }

  constructor(private readonly opts: LanTransportOptions) {
    super();
    this.name = opts.initialName;
  }

  // ───────────────────────── cycle de vie ─────────────────────────

  async start(): Promise<void> {
    await this.startServer();
    this.discovery = new Discovery({
      id: this.selfId,
      device: this.opts.device ?? 'pc',
      udpPort: this.opts.udpPort ?? DEFAULT_UDP_PORT,
      tcpPort: this.tcpPort,
      getName: () => this.name,
      getShare: () => (this.share.size > 0 ? { rev: this.shareRev, count: this.share.size } : null),
    });
    this.discovery.on('peers', (p) => this.emit('peers', p));
    this.discovery.on('interfaces', () => void this.refreshStatus());
    await this.discovery.start();
    await this.refreshStatus();
    this.statusTimer = setInterval(() => void this.refreshStatus(), 5000);
  }

  async stop(): Promise<void> {
    if (this.statusTimer) clearInterval(this.statusTimer);
    for (const j of [...this.jobs.values()]) j.cancel();
    for (const inc of [...this.incoming.values()]) {
      if (inc.state === 'active') this.finishIncoming(inc, 'cancelled', 'me');
    }
    await this.discovery?.stop();
    this.server?.closeAllConnections();
    this.server?.close();
  }

  setName(name: string): void {
    this.name = name;
    this.discovery?.announceNow();
  }

  getPeers(): Peer[] {
    return this.discovery?.getPeers() ?? [];
  }

  getStatus(): TransportStatus {
    return this.status;
  }

  getPort(): number {
    return this.tcpPort;
  }

  /** Les interfaces réseau ont changé (réseau FlowDrop créé ou arrêté) : on n'attend pas le prochain passage du minuteur. */
  refreshNetwork(): void {
    this.discovery?.refreshNow();
    void this.refreshStatus();
  }

  private async refreshStatus(): Promise<void> {
    const online = listInterfaces().length > 0;
    const networkName = online ? await getNetworkName() : null;
    if (online !== this.status.online || networkName !== this.status.networkName) {
      this.status = { online, networkName };
      this.emit('status', this.status);
    }
  }

  // ───────────────────────── serveur HTTP ─────────────────────────

  private startServer(): Promise<void> {
    const server = http.createServer((req, res) => {
      this.route(req, res).catch(() => sendJson(res, 500, { error: 'internal' }));
    });
    // Gros fichiers : aucune limite de durée globale ; on surveille l'inactivité à la place.
    server.requestTimeout = 0;
    server.timeout = 0;
    server.headersTimeout = 20_000;
    this.server = server;

    const wanted = this.opts.tcpPort ?? DEFAULT_TCP_PORT;
    return new Promise((resolve, reject) => {
      const tryListen = (port: number, fallback: boolean): void => {
        const onError = (err: NodeJS.ErrnoException): void => {
          if (err.code === 'EADDRINUSE' && fallback) tryListen(0, false);
          else reject(err);
        };
        server.once('error', onError);
        server.listen(port, '0.0.0.0', () => {
          server.off('error', onError);
          this.tcpPort = (server.address() as { port: number }).port;
          resolve();
        });
      };
      tryListen(wanted, wanted !== 0);
    });
  }

  private async route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;
    if (!path.startsWith(API_PREFIX + '/')) return sendJson(res, 404, { error: 'not-found' });
    const parts = path.slice(API_PREFIX.length + 1).split('/');
    const method = req.method ?? 'GET';

    if (method === 'GET' && parts[0] === 'info' && parts.length === 1) {
      return sendJson(res, 200, {
        app: 'flowdrop',
        v: PROTOCOL_VERSION,
        id: this.selfId,
        name: this.name,
        device: this.opts.device ?? 'pc',
      });
    }
    if (method === 'POST' && parts[0] === 'request' && parts.length === 1) {
      return this.handleRequest(req, res);
    }
    if (method === 'PUT' && parts[0] === 'files' && parts.length === 3) {
      return this.handleUpload(req, res, parts[1], parts[2]);
    }
    if (method === 'POST' && parts[0] === 'cancel' && parts.length === 2) {
      return this.handleCancel(req, res, parts[1]);
    }
    if (method === 'GET' && parts[0] === 'status' && parts.length === 2) {
      return this.handleStatus(req, res, parts[1]);
    }
    if (method === 'GET' && parts[0] === 'shares' && parts.length === 1) {
      return this.handleShareList(res);
    }
    if (method === 'GET' && parts[0] === 'shares' && parts.length === 2) {
      return this.handleShareFile(req, res, parts[1]);
    }
    sendJson(res, 404, { error: 'not-found' });
  }

  // ───────────────────────── réception (push) ─────────────────────────

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let body: any;
    try {
      body = await readJson(req, 16 * 1024 * 1024);
    } catch {
      return sendJson(res, 400, { error: 'bad-request' });
    }
    const sender = body?.sender;
    const files = validateFiles(body?.files);
    if (
      body?.v !== PROTOCOL_VERSION ||
      typeof body?.transferId !== 'string' ||
      !TID_RE.test(body.transferId) ||
      !sender ||
      typeof sender.id !== 'string' ||
      !ID_RE.test(sender.id) ||
      typeof sender.name !== 'string' ||
      !files ||
      this.incoming.has(body.transferId)
    ) {
      return sendJson(res, 400, { error: 'bad-request' });
    }
    const ip = req.socket.remoteAddress ?? '';
    const pending = [...this.incoming.values()].filter((i) => i.state === 'pending');
    if (pending.length >= 20 || pending.filter((i) => i.ip === ip).length >= 5) {
      return sendJson(res, 200, { accepted: false, reason: 'busy' });
    }

    const peer: PeerInfo = {
      id: sender.id,
      name: sender.name.replace(CTRL_RE, '').trim().slice(0, 64) || 'Appareil',
      device: sender.device === 'phone' ? 'phone' : 'pc',
    };
    const inc: Incoming = {
      id: body.transferId,
      peer,
      ip,
      files,
      total: files.reduce((a, f) => a + f.size, 0),
      state: 'pending',
      res,
      timer: null,
      token: rid(16),
      plan: null,
      tracker: null,
      doneIds: new Set(),
      active: null,
      lastActivity: Date.now(),
      watchdog: null,
    };
    this.incoming.set(inc.id, inc);
    const expiresAt = Date.now() + REQUEST_TIMEOUT_MS;
    inc.timer = setTimeout(() => this.decide(inc, false, 'timeout'), REQUEST_TIMEOUT_MS);
    // L'expéditeur a annulé / coupé pendant l'attente.
    res.on('close', () => {
      if (inc.state === 'pending' && !res.writableEnded) {
        inc.res = null;
        this.decide(inc, false, 'cancelled');
      }
    });
    const { items, hidden } = summarize(files);
    this.emit('incoming-request', {
      id: inc.id,
      peer,
      items,
      hiddenItems: hidden,
      fileCount: files.length,
      totalBytes: inc.total,
      expiresAt,
    });
  }

  respond(requestId: string, accept: boolean): void {
    const inc = this.incoming.get(requestId);
    if (!inc || inc.state !== 'pending') return;
    this.decide(inc, accept, accept ? 'ok' : 'declined');
  }

  private decide(inc: Incoming, accept: boolean, reason: string): void {
    if (inc.state !== 'pending') return;
    if (inc.timer) clearTimeout(inc.timer);
    inc.timer = null;
    const res = inc.res;
    inc.res = null;
    this.emit('incoming-request-closed', inc.id);

    const refuse = (why: string): void => {
      inc.state = 'declined';
      if (res) sendJson(res, 200, { accepted: false, reason: why });
      this.forgetLater(inc);
    };
    if (!accept) return refuse(reason);

    void (async () => {
      const free = await this.opts.store.freeSpace();
      if (free !== null && free < inc.total + SPACE_MARGIN) {
        // Le receveur voit aussi pourquoi l'envoi qu'il vient d'accepter n'a pas lieu.
        new Tracker(inc.id, 'receive', inc.peer, inc.total, inc.files.length, (t) => this.emit('transfer', t), 'transferring').set(
          'failed',
          { message: noSpaceMessage(inc.total, free) },
        );
        return refuse('no-space');
      }
      try {
        inc.plan = this.opts.store.plan(inc.files);
      } catch {
        return refuse('error');
      }
      if (res?.destroyed) return refuse('cancelled');
      inc.state = 'active';
      inc.tracker = new Tracker(
        inc.id,
        'receive',
        inc.peer,
        inc.total,
        inc.files.length,
        (t) => this.emit('transfer', t),
        'transferring',
      );
      inc.lastActivity = Date.now();
      inc.watchdog = setInterval(() => {
        if (inc.state === 'active' && Date.now() - inc.lastActivity > IDLE_TIMEOUT_MS) {
          this.finishIncoming(inc, 'failed', undefined, "Plus de nouvelles de l'expéditeur");
        }
      }, 5000);
      if (res) sendJson(res, 200, { accepted: true, token: inc.token });
    })();
  }

  private authIncoming(req: http.IncomingMessage, res: http.ServerResponse, tid: string): Incoming | null {
    const inc = this.incoming.get(tid);
    const token = String(req.headers['x-flowdrop-token'] ?? '');
    if (!inc || inc.state === 'pending' || inc.state === 'declined') {
      sendJson(res, 404, { error: 'unknown-transfer' });
      return null;
    }
    if (!safeEqual(token, inc.token)) {
      sendJson(res, 403, { error: 'bad-token' });
      return null;
    }
    return inc;
  }

  private handleStatus(req: http.IncomingMessage, res: http.ServerResponse, tid: string): void {
    const inc = this.authIncoming(req, res, tid);
    if (!inc) return;
    sendJson(res, 200, { state: inc.state, reason: inc.failReason, receivedFiles: inc.doneIds.size });
  }

  private handleCancel(req: http.IncomingMessage, res: http.ServerResponse, tid: string): void {
    const inc = this.authIncoming(req, res, tid);
    if (!inc) return;
    if (inc.state === 'active') this.finishIncoming(inc, 'cancelled', 'peer');
    sendJson(res, 200, { ok: true });
  }

  cancelIncoming(transferId: string): void {
    const inc = this.incoming.get(transferId);
    if (inc?.state === 'active') this.finishIncoming(inc, 'cancelled', 'me');
  }

  private finishIncoming(
    inc: Incoming,
    state: 'done' | 'cancelled' | 'failed',
    by?: 'me' | 'peer',
    message?: string,
  ): void {
    if (inc.state !== 'active') return;
    inc.state = state;
    if (inc.watchdog) clearInterval(inc.watchdog);
    const act = inc.active;
    inc.active = null;
    if (act) {
      // Prévient l'expéditeur avant de couper la connexion.
      sendJson(act.res, 410, { cancelled: true, by: by === 'me' ? 'receiver' : 'sender' });
      const sock = act.req.socket;
      setTimeout(() => sock?.destroy(), 150);
    }
    if (state !== 'done') inc.plan?.cleanup();
    inc.tracker?.set(state, { by, message });
    this.forgetLater(inc);
  }

  private forgetLater(inc: Incoming): void {
    // On garde une trace 60 s pour répondre correctement à /status ou à un PUT tardif.
    setTimeout(() => this.incoming.delete(inc.id), 60_000).unref();
  }

  private handleUpload(req: http.IncomingMessage, res: http.ServerResponse, tid: string, fid: string): void {
    const inc = this.authIncoming(req, res, tid);
    if (!inc) return;
    if (inc.state === 'cancelled') return sendJson(res, 410, { cancelled: true });
    if (inc.state !== 'active' || !inc.plan || !inc.tracker) return sendJson(res, 409, { error: 'not-active' });
    const planned = inc.plan.files.get(fid);
    if (!planned) return sendJson(res, 404, { error: 'unknown-file' });
    if (inc.doneIds.has(fid) || inc.active) return sendJson(res, 409, { error: 'conflict' });
    const len = Number(req.headers['content-length']);
    if (!Number.isSafeInteger(len) || len !== planned.meta.size) {
      return sendJson(res, 400, { error: 'bad-length' });
    }

    const plan = inc.plan;
    const tracker = inc.tracker;
    inc.active = { req, res, fid };
    inc.lastActivity = Date.now();
    tracker.current(planned.meta.name);
    const ws = plan.open(fid);
    const counter = countingTransform((n) => {
      inc.lastActivity = Date.now();
      tracker.add(n);
    }, planned.meta.size);

    pipeline(req, counter, ws, (err) => {
      void (async () => {
        if (inc.active?.fid === fid) inc.active = null;
        if (!ws.closed) await once(ws, 'close').catch(() => {});
        if (err || inc.state !== 'active') {
          plan.discardPartial(fid);
          if (err && inc.state === 'active') {
            if (isNoSpace(err)) {
              inc.failReason = 'no-space';
              this.finishIncoming(inc, 'failed', undefined, noSpaceMessage());
              if (!res.headersSent) sendJson(res, 507, { error: 'no-space' });
            } else {
              this.finishIncoming(inc, 'failed', undefined, 'Connexion interrompue');
            }
          }
          return;
        }
        try {
          plan.commit(fid);
        } catch (e) {
          plan.discardPartial(fid);
          const full = isNoSpace(e);
          if (full) inc.failReason = 'no-space';
          this.finishIncoming(inc, 'failed', undefined, full ? noSpaceMessage() : "Impossible d'écrire le fichier");
          return sendJson(res, full ? 507 : 500, { error: full ? 'no-space' : 'write-failed' });
        }
        inc.doneIds.add(fid);
        tracker.fileDone();
        const all = inc.doneIds.size === inc.files.length;
        sendJson(res, 200, { ok: true, done: all });
        if (all) this.finishIncoming(inc, 'done');
      })();
    });
  }

  // ───────────────────────── envoi (push) ─────────────────────────

  send(peerId: string, files: OutgoingFile[]): OutgoingHandle {
    const id = rid(12);
    const peer = this.getPeers().find((p) => p.id === peerId);
    const info: PeerInfo = peer
      ? { id: peer.id, name: peer.name, device: peer.device }
      : { id: peerId, name: 'Appareil', device: 'pc' };
    const total = files.reduce((a, f) => a + f.size, 0);
    const tracker = new Tracker(id, 'send', info, total, files.length, (t) => this.emit('transfer', t), 'waiting');

    let cancelledByMe = false;
    let currentReq: http.ClientRequest | null = null;
    let token: string | null = null;
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const base = (): http.RequestOptions => ({ host: peer?.address, port: peer?.port, agent });

    const handle: OutgoingHandle = {
      id,
      cancel: () => {
        if (cancelledByMe || tracker.isFinal) return;
        cancelledByMe = true;
        tracker.set('cancelled', { by: 'me' });
        const abort = (): void => {
          currentReq?.destroy();
          agent.destroy();
        };
        if (token && peer) {
          requestJson(
            {
              ...base(),
              agent: false,
              method: 'POST',
              path: `${API_PREFIX}/cancel/${id}`,
              headers: { 'X-FlowDrop-Token': token },
            },
            undefined,
            1500,
          )
            .catch(() => {})
            .finally(abort);
        } else abort();
      },
    };
    this.jobs.set(id, handle);

    void (async () => {
      try {
        if (!peer) throw new Error('Appareil introuvable');
        if (files.length === 0) throw new Error('Aucun fichier');
        const reqBody = {
          v: PROTOCOL_VERSION,
          transferId: id,
          sender: { id: this.selfId, name: this.name, device: this.opts.device ?? 'pc' },
          files: files.map(({ id: fid, name, size, relPath }) => ({ id: fid, name, size, relPath })),
        };
        const r = await requestJson(
          { ...base(), method: 'POST', path: `${API_PREFIX}/request` },
          reqBody,
          REQUEST_TIMEOUT_MS + 15_000,
          (rq) => (currentReq = rq),
        );
        if (cancelledByMe) return;
        if (r.status !== 200 || !r.body) throw new Error('Réponse invalide');
        if (!r.body.accepted) {
          const why = String(r.body.reason ?? 'declined');
          if (why === 'timeout') tracker.set('timeout', { by: 'peer' });
          else if (why === 'no-space')
            tracker.set('declined', { by: 'peer', message: "Pas assez de place sur le disque du destinataire" });
          else if (why === 'busy') tracker.set('declined', { by: 'peer', message: 'Destinataire occupé' });
          else tracker.set('declined', { by: 'peer' });
          return;
        }
        if (typeof r.body.token !== 'string') throw new Error('Réponse invalide');
        const tok: string = r.body.token;
        token = tok;
        tracker.set('transferring');

        for (const f of files) {
          if (cancelledByMe) return;
          tracker.current(f.name);
          await this.uploadFile(base(), id, tok, f, tracker, (rq) => (currentReq = rq));
          tracker.fileDone();
        }
        tracker.set('done');
      } catch (e) {
        if (cancelledByMe || tracker.isFinal) return;
        if (e instanceof PeerCancelled) return tracker.set('cancelled', { by: 'peer' });
        // Le destinataire a-t-il annulé de son côté ? On lui demande.
        if (token && peer) {
          try {
            const s = await requestJson(
              {
                ...base(),
                agent: false,
                method: 'GET',
                path: `${API_PREFIX}/status/${id}`,
                headers: { 'X-FlowDrop-Token': token },
              },
              undefined,
              2000,
            );
            if (s.body?.state === 'cancelled') return tracker.set('cancelled', { by: 'peer' });
            if (s.body?.reason === 'no-space')
              return tracker.set('failed', { message: 'Le disque du destinataire est plein : il doit libérer de la place.' });
          } catch {
            /* injoignable */
          }
        }
        tracker.set('failed', { message: e instanceof Error ? e.message : 'Échec du transfert' });
      } finally {
        agent.destroy();
        this.jobs.delete(id);
      }
    })();

    return handle;
  }

  private uploadFile(
    base: http.RequestOptions,
    tid: string,
    token: string,
    f: OutgoingFile,
    tracker: Tracker,
    setReq: (r: http.ClientRequest) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      fs.promises
        .stat(f.absPath)
        .then((st) => {
          if (!st.isFile() || st.size !== f.size) throw new Error(`Le fichier a changé : ${f.name}`);
          const rs = fs.createReadStream(f.absPath);
          const req = http.request(
            {
              ...base,
              method: 'PUT',
              path: `${API_PREFIX}/files/${encodeURIComponent(tid)}/${encodeURIComponent(f.id)}`,
              headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Length': f.size,
                'X-FlowDrop-Token': token,
              },
            },
            (res) => {
              res.resume();
              res.on('end', () => {
                if (res.statusCode === 200) return resolve();
                rs.destroy();
                req.destroy();
                reject(
                  res.statusCode === 410
                    ? new PeerCancelled()
                    : res.statusCode === 507
                      ? new Error('Le disque du destinataire est plein : il doit libérer de la place.')
                      : new Error(`Refusé par le destinataire (${res.statusCode})`),
                );
              });
              res.on('error', reject);
            },
          );
          setReq(req);
          req.setTimeout(IDLE_TIMEOUT_MS, () => req.destroy(new Error('Délai dépassé')));
          req.on('error', reject);
          pipeline(
            rs,
            countingTransform((n) => tracker.add(n), f.size),
            req,
            (err) => {
              if (err) reject(err);
            },
          );
        })
        .catch(reject);
    });
  }

  // ───────────────────────── partage (serveur) ─────────────────────────

  setShare(files: OutgoingFile[]): void {
    const next = new Map<string, ShareEntry>();
    const nextPathToId = new Map<string, string>();
    for (const f of files) {
      // L'id reste stable pour un même chemin tant que le partage vit (les cases cochées restent valides).
      const id = this.sharePathToId.get(f.absPath) ?? rid(9);
      nextPathToId.set(f.absPath, id);
      next.set(id, { id, absPath: f.absPath, meta: { id, name: f.name, size: f.size, relPath: f.relPath } });
    }
    const wasActive = this.share.size > 0;
    this.share = next;
    this.sharePathToId = nextPathToId;
    if (next.size === 0 && wasActive) {
      this.shareDownloads = 0;
      this.shareRecent = [];
    }
    this.shareRev++;
    this.emit('share-stats', this.getShareStats());
    this.discovery?.announceNow();
  }

  getShareStats(): ShareStats {
    let total = 0;
    for (const e of this.share.values()) total += e.meta.size;
    return {
      active: this.share.size > 0,
      fileCount: this.share.size,
      totalBytes: total,
      rev: this.shareRev,
      downloads: this.shareDownloads,
      recent: this.shareRecent.slice(),
    };
  }

  private handleShareList(res: http.ServerResponse): void {
    if (this.share.size === 0) return sendJson(res, 404, { error: 'not-sharing' });
    sendJson(res, 200, {
      v: PROTOCOL_VERSION,
      rev: this.shareRev,
      files: [...this.share.values()].map((e) => e.meta),
    });
  }

  private handleShareFile(req: http.IncomingMessage, res: http.ServerResponse, fid: string): void {
    // Le fichier est désigné UNIQUEMENT par son id opaque ; le client n'envoie jamais de chemin.
    const entry = ID_RE.test(fid) ? this.share.get(fid) : undefined;
    if (!entry) return sendJson(res, 404, { error: 'unknown-file' });
    let who = 'Quelqu’un';
    try {
      const raw = String(req.headers['x-flowdrop-name'] ?? '');
      who = decodeURIComponent(raw).replace(CTRL_RE, '').trim().slice(0, 64) || who;
    } catch {
      /* en-tête illisible */
    }
    fs.promises
      .stat(entry.absPath)
      .then((st) => {
        if (!st.isFile() || st.size !== entry.meta.size) return sendJson(res, 410, { error: 'changed' });
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': st.size,
          'Cache-Control': 'no-store',
        });
        pipeline(fs.createReadStream(entry.absPath), res, (err) => {
          if (err) return;
          this.shareDownloads++;
          this.shareRecent.unshift({ peerName: who, fileName: entry.meta.name });
          this.shareRecent.length = Math.min(this.shareRecent.length, 30);
          this.emit('share-stats', this.getShareStats());
        });
      })
      .catch(() => sendJson(res, 410, { error: 'gone' }));
  }

  // ───────────────────────── partage (client) ─────────────────────────

  async listShared(peerId: string): Promise<SharedListing> {
    const peer = this.getPeers().find((p) => p.id === peerId);
    if (!peer) throw new Error('Appareil introuvable');
    const r = await requestJson(
      { host: peer.address, port: peer.port, method: 'GET', path: `${API_PREFIX}/shares`, agent: false },
      undefined,
      8000,
    );
    if (r.status === 404) throw new Error('Cette personne ne partage plus rien');
    const files = r.status === 200 ? validateFiles(r.body?.files) : null;
    if (!files || !Number.isSafeInteger(r.body?.rev)) throw new Error('Réponse invalide');
    return { peer: { id: peer.id, name: peer.name, device: peer.device }, rev: r.body.rev, files };
  }

  download(peerId: string, files: FileMeta[]): OutgoingHandle {
    const id = rid(12);
    const peer = this.getPeers().find((p) => p.id === peerId);
    const info: PeerInfo = peer
      ? { id: peer.id, name: peer.name, device: peer.device }
      : { id: peerId, name: 'Appareil', device: 'pc' };
    const total = files.reduce((a, f) => a + f.size, 0);
    const tracker = new Tracker(
      id,
      'receive',
      info,
      total,
      files.length,
      (t) => this.emit('transfer', t),
      'transferring',
    );
    let plan: ReceivePlan | null = null;
    let cancelledByMe = false;
    let currentReq: http.ClientRequest | null = null;
    let currentRes: http.IncomingMessage | null = null;

    const handle: OutgoingHandle = {
      id,
      cancel: () => {
        if (cancelledByMe || tracker.isFinal) return;
        cancelledByMe = true;
        currentRes?.destroy();
        currentReq?.destroy();
        plan?.cleanup();
        tracker.set('cancelled', { by: 'me' });
      },
    };
    this.jobs.set(id, handle);

    void (async () => {
      try {
        if (!peer) throw new Error('Appareil introuvable');
        const valid = validateFiles(files);
        if (!valid) throw new Error('Liste de fichiers invalide');
        const free = await this.opts.store.freeSpace();
        if (free !== null && free < total + SPACE_MARGIN) throw new Error(noSpaceMessage(total, free));
        const p = this.opts.store.plan(valid);
        plan = p;
        for (const f of valid) {
          if (cancelledByMe) return;
          tracker.current(f.name);
          await new Promise<void>((resolve, reject) => {
            const req = http.request(
              {
                host: peer.address,
                port: peer.port,
                agent: false,
                method: 'GET',
                path: `${API_PREFIX}/shares/${encodeURIComponent(f.id)}`,
                headers: { 'X-FlowDrop-Id': this.selfId, 'X-FlowDrop-Name': encodeURIComponent(this.name) },
              },
              (res) => {
                currentRes = res;
                if (res.statusCode !== 200) {
                  res.resume();
                  const gone = res.statusCode === 404 || res.statusCode === 410;
                  return reject(new Error(gone ? `Fichier plus disponible : ${f.name}` : 'Téléchargement refusé'));
                }
                if (Number(res.headers['content-length']) !== f.size) {
                  res.resume();
                  return reject(new Error(`Le fichier a changé : ${f.name}`));
                }
                const ws = p.open(f.id);
                pipeline(
                  res,
                  countingTransform((n) => tracker.add(n), f.size),
                  ws,
                  (err) => {
                    void (async () => {
                      if (!ws.closed) await once(ws, 'close').catch(() => {});
                      if (err) {
                        p.discardPartial(f.id);
                        return reject(isNoSpace(err) ? new Error(noSpaceMessage()) : err);
                      }
                      try {
                        p.commit(f.id);
                        resolve();
                      } catch (e) {
                        p.discardPartial(f.id);
                        reject(isNoSpace(e) ? new Error(noSpaceMessage()) : e);
                      }
                    })();
                  },
                );
              },
            );
            currentReq = req;
            req.setTimeout(IDLE_TIMEOUT_MS, () => req.destroy(new Error('Délai dépassé')));
            req.on('error', reject);
            req.end();
          });
          tracker.fileDone();
        }
        tracker.set('done');
      } catch (e) {
        if (cancelledByMe || tracker.isFinal) return;
        plan?.cleanup();
        tracker.set('failed', { message: e instanceof Error ? e.message : 'Échec du téléchargement' });
      } finally {
        this.jobs.delete(id);
      }
    })();

    return handle;
  }
}
