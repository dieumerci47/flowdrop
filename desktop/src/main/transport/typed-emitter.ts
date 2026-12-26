import { EventEmitter } from 'node:events';

/** Petit EventEmitter typé : les noms d'événements et leurs arguments sont vérifiés à la compilation. */
export class TypedEmitter<E extends { [K in keyof E]: (...args: any[]) => void }> {
  private readonly ee = new EventEmitter();

  on<K extends keyof E & string>(event: K, listener: E[K]): void {
    this.ee.on(event, listener as (...a: any[]) => void);
  }

  off<K extends keyof E & string>(event: K, listener: E[K]): void {
    this.ee.off(event, listener as (...a: any[]) => void);
  }

  protected emit<K extends keyof E & string>(event: K, ...args: Parameters<E[K]>): void {
    this.ee.emit(event, ...args);
  }
}
