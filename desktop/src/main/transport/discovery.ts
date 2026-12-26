import dgram from 'node:dgram';
import {
  ANNOUNCE_INTERVAL_MS,
  APP_TAG,
  MULTICAST_GROUP,
  PEER_TTL_MS,
  PROTOCOL_VERSION,
} from '@shared/constants';
import type { DeviceType, Peer } from '@shared/types';
import { listInterfaces, type Iface } from './netinfo';
import { TypedEmitter } from './typed-emitter';

export interface DiscoveryOptions {
  id: string;
  device: DeviceType;
  udpPort: number;
  tcpPort: number;
  getName: () => string;
  getShare: () => { rev: number; count: number } | null;
}

interface DiscoveryEvents {
  peers: (peers: Peer[]) => void;
  /** Liste des interfaces réseau actives modifiée. */
  interfaces: (ifaces: Iface[]) => void;
}

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** Valide et normalise une annonce reçue. Retourne null si le paquet est invalide. */
export function parseAnnounce(buf: Buffer): any | null {
  if (buf.length > 1024) return null;
  let m: any;
  try {
    m = JSON.parse(buf.toString('utf8'));
  } catch {
    return null;
  }
  if (!m || m.app !== APP_TAG || m.v !== PROTOCOL_VERSION) return null;
  if (typeof m.id !== 'string' || !ID_RE.test(m.id)) return null;
  if (m.type === 'bye') return { type: 'bye', id: m.id };
  if (m.type !== 'announce') return null;
  if (typeof m.name !== 'string' || m.name.length === 0 || m.name.length > 64) return null;
  if (!Number.isInteger(m.port) || m.port < 1 || m.port > 65535) return null;
  const device: DeviceType = m.device === 'phone' ? 'phone' : 'pc';
  let share: { rev: number; count: number } | null = null;
  if (m.share && Number.isInteger(m.share.rev) && Number.isInteger(m.share.count) && m.share.count > 0) {
    share = { rev: m.share.rev, count: m.share.count };
  }
  // eslint-disable-next-line no-control-regex
  const name = m.name.replace(/[\u0000-\u001f\u007f]/g, '').trim() || 'Appareil';
  return { type: 'announce', id: m.id, name, device, port: m.port, share };
}

export class Discovery extends TypedEmitter<DiscoveryEvents> {
  private recv: dgram.Socket | null = null;
  private senders = new Map<string, { sock: dgram.Socket; iface: Iface }>();
  private joined = new Set<string>();
  private peers = new Map<string, Peer & { lastSeen: number; addrSeen: number }>();
  private timers: NodeJS.Timeout[] = [];
  private lastReplyAt = 0;
  private ifaceSig = '';
  private ifaces: Iface[] = [];

  constructor(private readonly opts: DiscoveryOptions) {
    super();
  }

  getPeers(): Peer[] {
    return [...this.peers.values()].map(({ lastSeen: _l, addrSeen: _a, ...p }) => p);
  }

  getInterfaces(): Iface[] {
    return this.ifaces;
  }

  async start(): Promise<void> {
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.recv = sock;
    sock.on('error', () => {
      /* ignoré : on continue d'annoncer */
    });
    sock.on('message', (msg, rinfo) => this.onMessage(msg, rinfo.address));
    await new Promise<void>((resolve) => {
      sock.once('error', () => resolve());
      sock.bind(this.opts.udpPort, '0.0.0.0', () => resolve());
    });

    this.refreshInterfaces();
    this.announce();
    this.timers.push(setInterval(() => this.announce(), ANNOUNCE_INTERVAL_MS));
    this.timers.push(setInterval(() => this.refreshInterfaces(), 3000));
    this.timers.push(setInterval(() => this.prune(), 1000));
  }

  /** Relit les interfaces réseau tout de suite (un Wi-Fi vient d'apparaître ou de disparaître). */
  refreshNow(): void {
    this.refreshInterfaces();
    this.announce();
  }

  /** Réannonce tout de suite (changement de nom ou de partage). */
  announceNow(): void {
    this.announce();
  }

  async stop(): Promise<void> {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    this.sendAll({ app: APP_TAG, v: PROTOCOL_VERSION, type: 'bye', id: this.opts.id });
    await new Promise((r) => setTimeout(r, 80));
    for (const { sock } of this.senders.values()) sock.close();
    this.senders.clear();
    this.recv?.close();
    this.recv = null;
  }

  private refreshInterfaces(): void {
    const ifaces = listInterfaces();
    const sig = ifaces.map((i) => i.address).sort().join(',');
    if (sig === this.ifaceSig) return;
    this.ifaceSig = sig;
    this.ifaces = ifaces;
    const wanted = new Set(ifaces.map((i) => i.address));

    for (const [addr, s] of this.senders) {
      if (!wanted.has(addr)) {
        s.sock.close();
        this.senders.delete(addr);
      }
    }
    for (const iface of ifaces) {
      if (this.senders.has(iface.address)) continue;
      const sock = dgram.createSocket({ type: 'udp4' });
      sock.on('error', () => {});
      try {
        sock.bind(0, iface.address, () => {
          try {
            sock.setBroadcast(true);
            sock.setMulticastInterface(iface.address);
            sock.setMulticastTTL(1);
          } catch {
            /* ignore */
          }
          this.sendOne(sock, iface, this.packet());
        });
        this.senders.set(iface.address, { sock, iface });
      } catch {
        sock.close();
      }
    }
    // Abonnement multicast sur chaque interface.
    for (const addr of [...this.joined]) {
      if (!wanted.has(addr)) {
        try {
          this.recv?.dropMembership(MULTICAST_GROUP, addr);
        } catch {
          /* ignore */
        }
        this.joined.delete(addr);
      }
    }
    for (const addr of wanted) {
      if (this.joined.has(addr)) continue;
      try {
        this.recv?.addMembership(MULTICAST_GROUP, addr);
        this.joined.add(addr);
      } catch {
        /* interface sans multicast : le broadcast prend le relais */
      }
    }
    this.emit('interfaces', ifaces);
  }

  private packet(): Buffer {
    const share = this.opts.getShare();
    const body: Record<string, unknown> = {
      app: APP_TAG,
      v: PROTOCOL_VERSION,
      type: 'announce',
      id: this.opts.id,
      name: this.opts.getName(),
      device: this.opts.device,
      port: this.opts.tcpPort,
    };
    if (share) body.share = share;
    return Buffer.from(JSON.stringify(body));
  }

  private announce(): void {
    this.sendAll(this.packet());
  }

  private sendAll(obj: Buffer | object): void {
    const buf = Buffer.isBuffer(obj) ? obj : Buffer.from(JSON.stringify(obj));
    for (const { sock, iface } of this.senders.values()) this.sendOne(sock, iface, buf);
  }

  private sendOne(sock: dgram.Socket, iface: Iface, buf: Buffer): void {
    const port = this.opts.udpPort;
    const targets = [iface.broadcast, '255.255.255.255', MULTICAST_GROUP];
    for (const t of targets) {
      try {
        sock.send(buf, port, t, () => {});
      } catch {
        /* ignore */
      }
    }
  }

  private onMessage(msg: Buffer, address: string): void {
    const m = parseAnnounce(msg);
    if (!m || m.id === this.opts.id) return;
    if (m.type === 'bye') {
      if (this.peers.delete(m.id)) this.emit('peers', this.getPeers());
      return;
    }
    const prev = this.peers.get(m.id);
    const now = Date.now();
    // Un même appareil peut être joint par plusieurs interfaces (Wi-Fi, WSL, VPN…) : on garde
    // l'adresse actuelle tant qu'elle répond, pour éviter les va-et-vient.
    const keep = prev && prev.address !== address && now - prev.addrSeen < 4000;
    const next = {
      id: m.id as string,
      name: m.name as string,
      device: m.device as DeviceType,
      address: keep ? prev.address : address,
      port: m.port as number,
      sharing: !!m.share,
      shareCount: m.share ? (m.share.count as number) : 0,
      shareRev: m.share ? (m.share.rev as number) : 0,
      lastSeen: now,
      addrSeen: keep ? prev.addrSeen : now,
    };
    this.peers.set(m.id, next);
    const changed =
      !prev ||
      prev.name !== next.name ||
      prev.address !== next.address ||
      prev.port !== next.port ||
      prev.device !== next.device ||
      prev.sharing !== next.sharing ||
      prev.shareCount !== next.shareCount ||
      prev.shareRev !== next.shareRev;
    if (changed) this.emit('peers', this.getPeers());
    // Nouvel appareil : on se présente tout de suite (au plus 1 fois / 500 ms).
    if (!prev && Date.now() - this.lastReplyAt > 500) {
      this.lastReplyAt = Date.now();
      this.announce();
    }
  }

  private prune(): void {
    const now = Date.now();
    let removed = false;
    for (const [id, p] of this.peers) {
      if (now - p.lastSeen > PEER_TTL_MS) {
        this.peers.delete(id);
        removed = true;
      }
    }
    if (removed) this.emit('peers', this.getPeers());
  }
}
