import type { PeerInfo, TransferDirection, TransferProgress, TransferState } from '@shared/types';

/** Débit lissé sur ~3 s. */
export class SpeedMeter {
  private samples: { t: number; b: number }[] = [];
  push(totalBytes: number): number {
    const now = Date.now();
    this.samples.push({ t: now, b: totalBytes });
    while (this.samples.length > 2 && now - this.samples[0].t > 3000) this.samples.shift();
    const first = this.samples[0];
    const dt = (now - first.t) / 1000;
    return dt > 0.2 ? Math.max(0, (totalBytes - first.b) / dt) : 0;
  }
}

/** Suit un transfert et émet des mises à jour limitées à ~6 par seconde (toujours immédiat sur changement d'état). */
export class Tracker {
  private readonly p: TransferProgress;
  private readonly meter = new SpeedMeter();
  private timer: NodeJS.Timeout | null = null;
  private lastEmit = 0;

  constructor(
    id: string,
    direction: TransferDirection,
    peer: PeerInfo,
    totalBytes: number,
    fileCount: number,
    private readonly sink: (t: TransferProgress) => void,
    state: TransferState,
  ) {
    this.p = {
      id,
      direction,
      peer,
      state,
      totalBytes,
      doneBytes: 0,
      speed: 0,
      eta: null,
      fileCount,
      filesDone: 0,
      currentFile: null,
    };
    this.flush();
  }

  get state(): TransferState {
    return this.p.state;
  }
  get isFinal(): boolean {
    return ['done', 'declined', 'timeout', 'cancelled', 'failed'].includes(this.p.state);
  }

  add(bytes: number): void {
    if (this.isFinal) return;
    this.p.doneBytes += bytes;
    const now = Date.now();
    if (now - this.lastEmit >= 160) this.flush();
    else if (!this.timer) this.timer = setTimeout(() => this.flush(), 160);
  }

  fileDone(): void {
    this.p.filesDone++;
    this.flush();
  }

  current(name: string | null): void {
    this.p.currentFile = name;
    this.flush();
  }

  set(state: TransferState, extra: { by?: 'me' | 'peer'; message?: string } = {}): void {
    if (this.isFinal) return;
    this.p.state = state;
    this.p.by = extra.by;
    this.p.message = extra.message;
    if (state === 'done') this.p.doneBytes = this.p.totalBytes;
    if (this.isFinal) {
      this.p.speed = 0;
      this.p.eta = null;
      this.p.currentFile = null;
    }
    this.flush();
  }

  private flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.lastEmit = Date.now();
    if (this.p.state === 'transferring') {
      this.p.speed = this.meter.push(this.p.doneBytes);
      const rest = this.p.totalBytes - this.p.doneBytes;
      this.p.eta = this.p.speed > 1 ? rest / this.p.speed : null;
    }
    this.sink({ ...this.p, peer: { ...this.p.peer } });
  }
}
