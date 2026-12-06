import type { EmuEventMap, EmuEventName } from '@alawiemux/types';

type Listener<T> = (payload: T) => void;

export class TypedEventEmitter {
  private readonly listeners = new Map<EmuEventName, Set<Listener<unknown>>>();

  on<K extends EmuEventName>(event: K, listener: Listener<EmuEventMap[K]>): () => void {
    let bucket = this.listeners.get(event);
    if (bucket === undefined) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }
    bucket.add(listener as Listener<unknown>);
    return () => {
      bucket?.delete(listener as Listener<unknown>);
    };
  }

  emit<K extends EmuEventName>(event: K, payload: EmuEventMap[K]): void {
    const bucket = this.listeners.get(event);
    if (bucket === undefined) {
      return;
    }
    for (const listener of bucket) {
      (listener as Listener<EmuEventMap[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
