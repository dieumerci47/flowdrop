import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FlowNetworkState, FlowNetStage } from '@shared/types';
import { buildQr } from '../qr';
import { TypedEmitter } from '../transport/typed-emitter';
import { WFD_SCRIPT } from './wfd-script';

// Réseau FlowDrop : le PC crée son propre Wi-Fi (sans Internet) pour les téléphones et les autres PC.
//  - Windows : Wi-Fi Direct « mode compatible » via un processus PowerShell compagnon (wfd-script.ts).
//  - Linux   : point d'accès NetworkManager (nmcli device wifi hotspot), si disponible.
//  - macOS   : non pris en charge (écran A31).
// Rien n'est enregistré : nom et mot de passe sont tirés au hasard à chaque création et disparaissent à l'arrêt.

export interface FlowNetworkEvents {
  change: () => void;
}

export interface FlowNetworkOptions {
  /** Étape 3 : ouvrir la page pour les téléphones. Rejeter fait échouer la création. */
  openPhonePage: () => Promise<void>;
  /** La liste des interfaces réseau vient de changer (apparition ou disparition du Wi-Fi FlowDrop). */
  onInterfaces: () => void;
  /** Le réseau vient de s'arrêter : préfixe d'adresse (« 192.168.137. ») pour fermer les sessions qui étaient dessus. */
  onStopped: (subnetPrefix: string) => void;
}

/** Adresse du PC sur le réseau créé : fixée par Windows (192.168.137.1) ou NetworkManager (10.42.0.1). */
const SUBNET_WIN = '192.168.137.';
const SUBNET_LINUX = '10.42.0.';
const MAX_DEVICES = 8;
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // sans 0 o 1 l i : lisible à voix haute

export function randomSsid(): string {
  return `FlowDrop-${crypto.randomInt(1000, 10000)}`;
}

/** 8 caractères au hasard, groupés par 4 (« k7mq-x4pt », environ 40 bits) : assez pour résister à un craquage hors ligne. */
export function randomPassword(): string {
  let s = '';
  for (let i = 0; i < 8; i++) {
    s += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
    if (i === 3) s += '-';
  }
  return s;
}

/** Texte du QR code « rejoindre le Wi-Fi » (format standard lu par l'appareil photo d'iOS et d'Android). */
export function wifiQrText(ssid: string, password: string): string {
  const esc = (v: string): string => v.replace(/([\\;,:"])/g, '\\$1');
  return `WIFI:T:WPA;S:${esc(ssid)};P:${esc(password)};;`;
}

function run(cmd: string, args: string[], timeout = 15_000): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (e, stdout, stderr) => resolve({ ok: !e, out: String(stdout), err: String(stderr || e?.message || '') }));
  });
}

type Step = 1 | 2 | 3;

export class FlowNetwork extends TypedEmitter<FlowNetworkEvents> {
  private stage: FlowNetStage = 'idle';
  private step: Step = 1;
  private ssid = '';
  private password = '';
  private address: string | null = null;
  private wifiQr: FlowNetworkState['wifiQr'] = null;
  private error: FlowNetworkState['error'];
  private supported = true;
  private unsupportedReason: FlowNetworkState['unsupportedReason'];

  private child: ChildProcessWithoutNullStreams | null = null;
  private scriptFile = '';
  private buf = '';
  private watch: NodeJS.Timeout | null = null;
  private timeout: NodeJS.Timeout | null = null;
  private attempt = 0; // numéro de la tentative en cours (ignore les événements d'une tentative annulée)
  private linuxConn: { uuid: string } | null = null;
  private linuxDev = '';
  private stopping: Promise<void> | null = null;

  constructor(private readonly opts: FlowNetworkOptions) {
    super();
    // Tests : FLOWDROP_TEST_NET=unsupported (écran A31) | fail (A32) | hold (reste à l'étape 2, écran A27).
    if (process.env.FLOWDROP_TEST_NET === 'unsupported') this.markUnsupported('driver');
    else if (process.platform === 'darwin') this.markUnsupported('platform');
    else if (process.platform !== 'win32' && process.platform !== 'linux') this.markUnsupported('platform');
    else if (process.platform === 'linux') void this.probeLinux();
  }

  private markUnsupported(why: NonNullable<FlowNetworkState['unsupportedReason']>): void {
    this.supported = false;
    this.unsupportedReason = why;
  }

  get subnet(): string {
    return process.platform === 'linux' ? SUBNET_LINUX : SUBNET_WIN;
  }

  get isActive(): boolean {
    return this.stage === 'active';
  }

  get isBusy(): boolean {
    return this.stage === 'creating' || this.stage === 'active';
  }

  /** Adresse réelle du PC sur le réseau FlowDrop, lue sur les interfaces (null si l'interface n'existe pas). */
  gatewayAddress(): string | null {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const i of list ?? []) {
        if (i.family === 'IPv4' && !i.internal && i.address.startsWith(this.subnet)) return i.address;
      }
    }
    return null;
  }

  /** Identifiants du réseau tant qu'il est actif (pour la page des téléphones), sinon null. */
  info(): { ssid: string; password: string; address: string | null; subnet: string } | null {
    if (this.stage !== 'active') return null;
    return { ssid: this.ssid, password: this.password, address: this.address ?? this.gatewayAddress(), subnet: this.subnet };
  }

  getState(devices: { phones: number; pcs: number }): FlowNetworkState {
    return {
      supported: this.supported,
      unsupportedReason: this.unsupportedReason,
      stage: this.stage,
      step: this.step,
      ssid: this.ssid,
      password: this.stage === 'active' || this.stage === 'creating' ? this.password : '',
      address: this.stage === 'active' ? (this.address ?? this.gatewayAddress()) : null,
      wifiQr: this.stage === 'active' ? this.wifiQr : null,
      error: this.stage === 'failed' ? this.error : undefined,
      devices,
      maxDevices: MAX_DEVICES,
    };
  }

  private changed(): void {
    this.emit('change');
  }

  // ───────────────────────── création ─────────────────────────

  async create(): Promise<void> {
    if (!this.supported || this.stage === 'creating' || this.stage === 'active') return;
    if (this.stopping) await this.stopping;
    this.stage = 'creating';
    this.step = 1;
    this.error = undefined;
    this.ssid = randomSsid();
    this.password = randomPassword();
    this.address = null;
    this.wifiQr = null;
    const myRun = ++this.attempt;
    this.changed();
    // Garde-fou : une création ne dure jamais plus d'une minute.
    this.timeout = setTimeout(() => {
      if (this.attempt === myRun && this.stage === 'creating') void this.fail(myRun, 'Le Wi-Fi ne répond pas.', 'Délai dépassé (60 s) pendant la création du réseau');
    }, 60_000);
    const test = process.env.FLOWDROP_TEST_NET;
    if (test === 'fail' || test === 'hold') {
      await new Promise((r) => setTimeout(r, 800));
      this.step = 2;
      this.changed();
      if (test === 'fail') {
        await new Promise((r) => setTimeout(r, 1500));
        return this.fail(myRun, '', 'Wi-Fi Direct, réponse du pilote « AccessDenied »');
      }
      return;
    }
    try {
      if (process.platform === 'win32') this.startWindows(myRun);
      else await this.startLinux(myRun);
    } catch (e) {
      await this.fail(myRun, '', e instanceof Error ? e.message : String(e));
    }
  }

  private async fail(myRun: number, message: string, detail: string): Promise<void> {
    if (this.attempt !== myRun) return;
    await this.teardown();
    this.stage = 'failed';
    this.error = {
      message: message || 'Windows a refusé de démarrer le Wi-Fi : le pilote de la carte Wi-Fi a dit non.',
      detail,
    };
    this.changed();
    this.opts.onInterfaces();
  }

  private async finishCreation(myRun: number): Promise<void> {
    if (this.attempt !== myRun || this.stage !== 'creating') return;
    // Étape 2 terminée : attendre que l'interface (192.168.137.1) apparaisse, au plus 10 s.
    for (let i = 0; i < 34 && this.attempt === myRun && !this.gatewayAddress(); i++) await new Promise((r) => setTimeout(r, 300));
    if (this.attempt !== myRun || this.stage !== 'creating') return;
    this.address = this.gatewayAddress();
    this.wifiQr = buildQr(wifiQrText(this.ssid, this.password), 'M');
    this.step = 3;
    this.changed();
    this.opts.onInterfaces();
    try {
      await this.opts.openPhonePage();
    } catch (e) {
      return this.fail(myRun, 'Le réseau est prêt mais la page pour les téléphones ne s’est pas ouverte.', e instanceof Error ? e.message : String(e));
    }
    if (this.attempt !== myRun || this.stage !== 'creating') return;
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = null;
    this.stage = 'active';
    this.changed();
    this.opts.onInterfaces();
    // Surveille l'interface : si elle disparaît (pilote, mode Avion), le réseau est mort.
    this.watch = setInterval(() => {
      if (this.attempt !== myRun || this.stage !== 'active') return;
      this.opts.onInterfaces();
      this.changed();
    }, 4000);
  }

  // ───────────────────────── Windows ─────────────────────────

  private startWindows(myRun: number): void {
    this.scriptFile = path.join(os.tmpdir(), `flowdrop-wfd-${crypto.randomBytes(6).toString('hex')}.ps1`);
    fs.writeFileSync(this.scriptFile, WFD_SCRIPT, { encoding: 'ascii', mode: 0o600, flag: 'wx' });
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptFile], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    this.buf = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d: string) => {
      this.buf += d;
      let i: number;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (!line) continue;
        try {
          this.onWin(myRun, JSON.parse(line));
        } catch {
          /* ligne illisible : ignorée */
        }
      }
    });
    child.stderr.on('data', () => {});
    child.stdin.on('error', () => {});
    child.on('error', (e) => void this.fail(myRun, 'PowerShell ne peut pas être lancé sur ce PC.', e.message));
    child.on('exit', (code) => {
      if (this.child !== child) return;
      this.child = null;
      this.removeScript();
      if (this.attempt !== myRun) return;
      if (this.stage === 'creating') void this.fail(myRun, '', `Le processus Wi-Fi s’est arrêté (code ${code})`);
      else if (this.stage === 'active') void this.fail(myRun, 'Le réseau FlowDrop s’est arrêté.', `Processus Wi-Fi terminé (code ${code})`);
    });
  }

  private removeScript(): void {
    if (this.scriptFile) {
      try {
        fs.unlinkSync(this.scriptFile);
      } catch {
        /* déjà supprimé */
      }
      this.scriptFile = '';
    }
  }

  private send(o: object): void {
    try {
      this.child?.stdin.write(JSON.stringify(o) + '\n');
    } catch {
      /* processus fermé */
    }
  }

  private onWin(myRun: number, m: { ev: string; why?: string; error?: string; detail?: string }): void {
    if (this.attempt !== myRun) return;
    switch (m.ev) {
      case 'ready':
        this.removeScript(); // PowerShell a lu le script : on ne laisse rien sur le disque
        this.step = 2;
        this.changed();
        this.send({ cmd: 'start', ssid: this.ssid, pass: this.password });
        break;
      case 'unsupported':
        this.markUnsupported(m.why === 'no-wifi' ? 'no-wifi' : 'driver');
        void this.teardown().then(() => {
          this.stage = 'idle';
          this.changed();
          this.opts.onInterfaces();
        });
        break;
      case 'started':
        if (this.stage === 'creating') void this.finishCreation(myRun);
        break;
      case 'aborted':
        if (this.stage === 'creating') void this.fail(myRun, '', `Wi-Fi Direct, réponse du pilote « ${m.error ?? 'Aborted'} »`);
        else if (this.stage === 'active') void this.fail(myRun, 'Le réseau FlowDrop s’est arrêté : Windows l’a coupé.', `Wi-Fi Direct, réponse du pilote « ${m.error ?? 'Aborted'} »`);
        break;
    }
  }

  // ───────────────────────── Linux (NetworkManager) ─────────────────────────

  private async probeLinux(): Promise<void> {
    const r = await run('nmcli', ['-t', '-f', 'DEVICE,TYPE', 'device'], 4000);
    const dev = r.ok ? r.out.split('\n').map((l) => l.split(':')).find((p) => p[1] === 'wifi') : undefined;
    if (!dev) {
      this.markUnsupported(r.ok ? 'no-wifi' : 'platform');
      this.changed();
    } else this.linuxDev = dev[0];
  }

  private async startLinux(myRun: number): Promise<void> {
    if (!this.linuxDev) await this.probeLinux();
    if (!this.supported) {
      this.stage = 'idle';
      this.changed();
      return;
    }
    this.step = 2;
    this.changed();
    const r = await run('nmcli', ['device', 'wifi', 'hotspot', 'ifname', this.linuxDev, 'ssid', this.ssid, 'password', this.password], 30_000);
    if (this.attempt !== myRun) return;
    if (!r.ok) return this.fail(myRun, 'Le système a refusé de démarrer le Wi-Fi : la carte Wi-Fi n’accepte pas de créer un réseau.', r.err.trim() || 'nmcli hotspot a échoué');
    const act = await run('nmcli', ['-t', '-f', 'NAME,UUID,DEVICE', 'connection', 'show', '--active'], 5000);
    const line = act.out.split('\n').map((l) => l.split(':')).find((p) => p[2] === this.linuxDev);
    if (line) this.linuxConn = { uuid: line[1] };
    await this.finishCreation(myRun);
  }

  // ───────────────────────── arrêt ─────────────────────────

  /** Arrête le réseau (ou annule sa création). Le Wi-Fi FlowDrop disparaît tout de suite. */
  stop(): Promise<void> {
    if (this.stopping) return this.stopping;
    if (this.stage === 'idle' || this.stage === 'failed') {
      if (this.stage === 'failed') {
        this.stage = 'idle';
        this.error = undefined;
        this.changed();
      }
      return Promise.resolve();
    }
    this.attempt++;
    this.stopping = (async () => {
      await this.teardown();
      this.stage = 'idle';
      this.ssid = '';
      this.password = '';
      this.address = null;
      this.wifiQr = null;
      this.error = undefined;
      this.stopping = null;
      this.changed();
      this.opts.onStopped(this.subnet);
      this.opts.onInterfaces();
    })();
    return this.stopping;
  }

  /** Libère le processus compagnon / le point d'accès sans changer l'état affiché. */
  private async teardown(): Promise<void> {
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = null;
    if (this.watch) clearInterval(this.watch);
    this.watch = null;
    const child = this.child;
    this.child = null;
    if (child) {
      const exited = new Promise<void>((r) => child.once('exit', () => r()));
      try {
        child.stdin.write(JSON.stringify({ cmd: 'stop' }) + '\n');
        child.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n');
        child.stdin.end();
      } catch {
        /* déjà fermé */
      }
      await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
      if (child.exitCode === null) child.kill();
    }
    this.removeScript();
    if (this.linuxConn) {
      const { uuid } = this.linuxConn;
      this.linuxConn = null;
      await run('nmcli', ['connection', 'down', 'uuid', uuid], 10_000);
      await run('nmcli', ['connection', 'delete', 'uuid', uuid], 10_000);
    }
  }

  /** Fermeture de l'appli : le réseau disparaît avec elle. */
  async dispose(): Promise<void> {
    this.attempt++;
    await this.teardown();
    this.stage = 'idle';
  }

  /** Dernier recours, synchrone (sortie brutale du processus). */
  killNow(): void {
    try {
      this.child?.kill();
    } catch {
      /* ignore */
    }
    this.removeScript();
  }
}
