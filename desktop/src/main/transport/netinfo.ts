import { execFile } from 'node:child_process';
import os from 'node:os';

export interface Iface {
  address: string;
  broadcast: string;
}

function ipToInt(ip: string): number {
  return ip.split('.').reduce((a, b) => ((a << 8) | Number(b)) >>> 0, 0) >>> 0;
}
function intToIp(n: number): string {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

/** Interfaces IPv4 non-loopback avec leur adresse de broadcast dirigé. */
export function listInterfaces(): Iface[] {
  const out: Iface[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list ?? []) {
      if (i.family !== 'IPv4' || i.internal) continue;
      const mask = ipToInt(i.netmask);
      const bc = ((ipToInt(i.address) & mask) | (~mask >>> 0)) >>> 0;
      out.push({ address: i.address, broadcast: intToIp(bc) });
    }
  }
  return out;
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 3000, windowsHide: true }, (err, stdout) =>
      resolve(err ? '' : String(stdout)),
    );
  });
}

/** Nom du réseau Wi-Fi (SSID) si on arrive à le trouver, sinon null. Jamais bloquant ni fatal. */
export async function getNetworkName(): Promise<string | null> {
  try {
    if (process.platform === 'win32') {
      const out = await run('netsh', ['wlan', 'show', 'interfaces']);
      // Une carte par bloc ; on écarte l'adaptateur virtuel Wi-Fi Direct (c'est le réseau FlowDrop créé par ce PC, pas son Wi-Fi).
      for (const block of out.split(/\r?\n[ \t]*\r?\n/)) {
        if (/virtual/i.test(block)) continue;
        const m = /^\s*SSID\s*:\s*(.+?)\s*$/m.exec(block);
        if (m) return m[1];
      }
      return null;
    }
    if (process.platform === 'darwin') {
      const out = await run('networksetup', ['-getairportnetwork', 'en0']);
      const m = /Current Wi-Fi Network:\s*(.+)/.exec(out);
      return m ? m[1].trim() : null;
    }
    const out = (await run('iwgetid', ['-r'])).trim();
    if (out) return out;
    const nm = await run('nmcli', ['-t', '-f', 'active,ssid', 'dev', 'wifi']);
    const line = nm.split('\n').find((l) => l.startsWith('yes:'));
    return line ? line.slice(4).trim() || null : null;
  } catch {
    return null;
  }
}
