import fs from 'node:fs';
import path from 'node:path';
import { MAX_FILES_PER_TRANSFER } from '@shared/constants';
import type { SelectionRoot } from '@shared/types';
import type { OutgoingFile } from './transport/Transport';

interface Root extends SelectionRoot {
  absPath: string;
  files: { absPath: string; relPath: string; name: string; size: number }[];
}

/** Liste de fichiers/dossiers choisis (en mémoire uniquement). Les dossiers gardent leur arborescence. */
export class SelectionStore {
  private roots: Root[] = [];
  busy = false;

  list(): SelectionRoot[] {
    return this.roots.map(({ id, name, kind, fileCount, size }) => ({ id, name, kind, fileCount, size }));
  }

  paths(): string[] {
    return this.roots.map((r) => r.absPath);
  }

  totalFiles(): number {
    return this.roots.reduce((a, r) => a + r.fileCount, 0);
  }

  async add(paths: string[]): Promise<string | null> {
    this.busy = true;
    let error: string | null = null;
    try {
      for (const p of paths) {
        if (typeof p !== 'string' || !path.isAbsolute(p)) continue;
        const abs = path.resolve(p);
        if (this.roots.some((r) => r.absPath === abs)) continue;
        let st: fs.Stats;
        try {
          st = await fs.promises.lstat(abs);
        } catch {
          continue;
        }
        if (st.isSymbolicLink()) continue;
        const name = path.basename(abs) || abs;
        if (st.isFile()) {
          this.roots.push({
            id: String(Date.now()) + Math.random().toString(36).slice(2, 7),
            name,
            kind: 'file',
            fileCount: 1,
            size: st.size,
            absPath: abs,
            files: [{ absPath: abs, relPath: name, name, size: st.size }],
          });
        } else if (st.isDirectory()) {
          const files: Root['files'] = [];
          const budget = MAX_FILES_PER_TRANSFER - this.totalFiles();
          const ok = await this.walk(abs, name, files, budget);
          if (!ok) {
            error = 'Trop de fichiers (maximum 100 000 par envoi).';
            continue;
          }
          if (files.length === 0) continue;
          this.roots.push({
            id: String(Date.now()) + Math.random().toString(36).slice(2, 7),
            name,
            kind: 'folder',
            fileCount: files.length,
            size: files.reduce((a, f) => a + f.size, 0),
            absPath: abs,
            files,
          });
        }
      }
    } finally {
      this.busy = false;
    }
    return error;
  }

  private async walk(dir: string, rel: string, out: Root['files'], budget: number): Promise<boolean> {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return true; // dossier illisible : ignoré
    }
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      const relPath = rel + '/' + e.name;
      if (e.isSymbolicLink()) continue; // jamais de lien symbolique (évite boucles et sorties du dossier)
      if (e.isDirectory()) {
        if (!(await this.walk(abs, relPath, out, budget))) return false;
      } else if (e.isFile()) {
        try {
          const st = await fs.promises.stat(abs);
          out.push({ absPath: abs, relPath, name: e.name, size: st.size });
        } catch {
          continue;
        }
        if (out.length > budget) return false;
      }
    }
    return true;
  }

  remove(id: string): void {
    this.roots = this.roots.filter((r) => r.id !== id);
  }

  clear(): void {
    this.roots = [];
  }

  /** Liste à plat prête pour le transport (ids simples, chemins locaux conservés côté main). */
  flatten(): OutgoingFile[] {
    const out: OutgoingFile[] = [];
    let i = 0;
    for (const r of this.roots) {
      for (const f of r.files) {
        out.push({ id: String(i++), name: f.name, size: f.size, relPath: f.relPath, absPath: f.absPath });
      }
    }
    return out;
  }
}
