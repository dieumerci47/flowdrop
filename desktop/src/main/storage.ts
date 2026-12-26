import fs from 'node:fs';
import path from 'node:path';
import type { FileMeta } from '@shared/types';

const FORBIDDEN_CHARS = /[<>:"/\|?*\u0000-\u001f\u007f]/g;
const RESERVED_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const MAX_SEGMENT = 150;
const MAX_DEPTH = 32;

/**
 * Nettoie UN segment de chemin (nom de fichier ou de dossier) reçu d'un autre appareil.
 * Le résultat est toujours un nom simple, valide sous Windows, macOS et Linux.
 */
export function sanitizeSegment(raw: string): string {
  let s = String(raw).normalize('NFC').replace(FORBIDDEN_CHARS, '_');
  // Windows refuse les noms qui finissent par un point ou une espace, et ceux qui commencent par une espace.
  s = s.replace(/^\s+/, '').replace(/[. ]+$/, '');
  if (s === '' || s === '.' || s === '..') s = '_';
  if (RESERVED_WINDOWS.test(s)) s = '_' + s;
  if (s.length > MAX_SEGMENT) {
    const ext = path.extname(s);
    const keep = ext.length > 0 && ext.length <= 16 ? ext : '';
    s = s.slice(0, MAX_SEGMENT - keep.length) + keep;
    s = s.replace(/[. ]+$/, '') || '_';
  }
  return s;
}

/**
 * Nettoie un chemin relatif reçu : sépare sur "/" ET "\", ignore les segments vides, "." et "..",
 * ne conserve jamais de lettre de lecteur / racine, limite la profondeur.
 */
export function sanitizeRelPath(raw: string, fallbackName: string): string[] {
  const parts = String(raw)
    .split(/[\/]+/)
    .filter((p) => p !== '' && p !== '.' && p !== '..');
  if (parts.length === 0) parts.push(fallbackName);
  const segs = parts.slice(-MAX_DEPTH).map(sanitizeSegment);
  return segs;
}

/** Retourne true si `child` est strictement à l'intérieur de `parent`. */
export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function exists(p: string): boolean {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

/** "nom.ext" -> "nom (1).ext", "nom (2).ext"... jusqu'à trouver un nom libre. */
function uniqueName(dir: string, name: string, reserved: Set<string>): string {
  const ext = path.extname(name);
  const base = ext ? name.slice(0, -ext.length) : name;
  let candidate = name;
  for (let i = 1; exists(path.join(dir, candidate)) || reserved.has(candidate.toLowerCase()); i++) {
    candidate = `${base} (${i})${ext}`;
  }
  return candidate;
}

export interface PlannedFile {
  meta: FileMeta;
  finalPath: string;
  partPath: string;
}

export interface ReceivePlan {
  baseDir: string;
  files: Map<string, PlannedFile>;
  /** Ouvre le fichier .part en écriture (crée les dossiers). */
  open(fileId: string): fs.WriteStream;
  /** Renomme le .part en nom final (évite un écrasement de dernière minute). */
  commit(fileId: string): string;
  /** Supprime le fichier partiel de ce fichier. */
  discardPartial(fileId: string): void;
  /** Supprime tous les partiels restants + dossiers vides créés pour ce transfert. */
  cleanup(): void;
}

/** Marge gardée libre sur le disque (fichiers système, miniatures…). */
export const SPACE_MARGIN = 64 * 1024 * 1024;

/** Le disque est plein (Windows ERROR_DISK_FULL est traduit en ENOSPC par Node). */
export function isNoSpace(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOSPC' || code === 'EDQUOT';
}

/** Taille lisible pour les messages d'erreur (ex. « 1,2 Go »). */
export function humanSize(n: number): string {
  const u = ['octets', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : v.toLocaleString('fr-FR', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${u[i]}`;
}

export function noSpaceMessage(needed?: number, free?: number | null): string {
  if (needed !== undefined && free !== undefined && free !== null)
    // On annonce la place vraiment utilisable (la marge de sécurité est déjà retirée).
    return `Plus assez de place sur ce PC : il faut ${humanSize(needed)}, il reste ${humanSize(Math.max(0, free - SPACE_MARGIN))} utilisables. Libère de l'espace puis réessaie.`;
  return "Le disque de ce PC est plein : le fichier n'a pas pu être enregistré. Libère de l'espace puis réessaie.";
}

// Test uniquement : FLOWDROP_TEST_FREE_BYTES simule un disque presque plein (place libre annoncée,
// puis erreur ENOSPC quand on écrit au-delà). Sans cette variable, rien ne change.
const FAKE_FREE = Number(process.env.FLOWDROP_TEST_FREE_BYTES) || 0;
let fakeUsed = 0;
function limitForTest(ws: fs.WriteStream): void {
  if (!FAKE_FREE) return;
  const full = (): Error => Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
  const w = ws as unknown as { _write: Function; _writev?: Function };
  const orig = w._write.bind(ws);
  w._write = (chunk: Buffer, enc: BufferEncoding, cb: (e?: Error | null) => void) => {
    fakeUsed += chunk.length;
    if (fakeUsed > FAKE_FREE) return cb(full());
    orig(chunk, enc, cb);
  };
  w._writev = undefined;
}

export class ReceiveStore {
  constructor(private readonly getBaseDir: () => string) {}

  baseDir(): string {
    return this.getBaseDir();
  }

  /** Espace disque libre (octets) à l'endroit de réception, ou null si inconnu. */
  async freeSpace(): Promise<number | null> {
    try {
      fs.mkdirSync(this.baseDir(), { recursive: true });
      if (FAKE_FREE) return process.env.FLOWDROP_TEST_HIDE_FREE === '1' ? null : Math.max(0, FAKE_FREE - fakeUsed);
      const st = await fs.promises.statfs(this.baseDir());
      return Number(st.bavail) * Number(st.bsize);
    } catch {
      return null;
    }
  }

  plan(files: FileMeta[]): ReceivePlan {
    const baseDir = path.resolve(this.baseDir());
    fs.mkdirSync(baseDir, { recursive: true });

    // Le premier segment (fichier ou dossier racine) est rendu unique une seule fois par transfert.
    const topMap = new Map<string, string>();
    const reservedTop = new Set<string>();
    const planned = new Map<string, PlannedFile>();
    const touchedDirs = new Set<string>();

    for (const meta of files) {
      const segs = sanitizeRelPath(meta.relPath, meta.name);
      const topKey = segs[0].toLowerCase();
      let top = topMap.get(topKey);
      if (top === undefined) {
        top = uniqueName(baseDir, segs[0], reservedTop);
        reservedTop.add(top.toLowerCase());
        topMap.set(topKey, top);
      }
      segs[0] = top;
      const finalPath = path.resolve(baseDir, ...segs);
      if (!isInside(baseDir, finalPath)) throw new Error('Chemin refusé');
      planned.set(meta.id, { meta, finalPath, partPath: finalPath + '.flowdrop-part' });
      if (segs.length > 1) touchedDirs.add(path.dirname(finalPath));
    }

    const openStreams = new Set<fs.WriteStream>();
    const discard = (id: string): void => {
      const f = planned.get(id);
      if (!f) return;
      try {
        fs.rmSync(f.partPath, { force: true });
      } catch {
        /* ignore */
      }
    };

    return {
      baseDir,
      files: planned,
      open(fileId) {
        const f = planned.get(fileId);
        if (!f) throw new Error('Fichier inconnu');
        fs.mkdirSync(path.dirname(f.finalPath), { recursive: true });
        const ws = fs.createWriteStream(f.partPath, { flags: 'w' });
        limitForTest(ws);
        openStreams.add(ws);
        ws.once('close', () => openStreams.delete(ws));
        return ws;
      },
      commit(fileId) {
        const f = planned.get(fileId);
        if (!f) throw new Error('Fichier inconnu');
        let target = f.finalPath;
        if (exists(target)) {
          const dir = path.dirname(target);
          target = path.join(dir, uniqueName(dir, path.basename(target), new Set()));
        }
        if (!isInside(baseDir, target)) throw new Error('Chemin refusé');
        fs.renameSync(f.partPath, target);
        return target;
      },
      discardPartial: discard,
      cleanup() {
        for (const ws of openStreams) ws.destroy();
        for (const id of planned.keys()) discard(id);
        // Retire les dossiers vides créés par ce transfert, du plus profond au plus haut.
        const dirs = [...touchedDirs].sort((a, b) => b.length - a.length);
        for (const d of dirs) {
          let cur = d;
          while (isInside(baseDir, cur)) {
            try {
              fs.rmdirSync(cur); // échoue si non vide : c'est voulu
            } catch {
              break;
            }
            cur = path.dirname(cur);
          }
        }
      },
    };
  }
}
