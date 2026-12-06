import type { GuestMemoryBus, MemoryWatchHandle, MemoryWidth } from '@alawiemux/types';

interface WatchEntry {
  readonly address: number;
  readonly width: MemoryWidth;
  readonly callback: (nextValue: number, prevValue: number, address: number) => void;
  lastValue: number;
}

export class TypedGuestMemoryBus implements GuestMemoryBus {
  private buffer: Uint8Array;
  private view: DataView;
  private readonly watchers = new Set<WatchEntry>();
  private readonly onWrite?: (address: number, bytes: Uint8Array) => void;

  constructor(
    byteLength = 65_536,
    existingBuffer?: ArrayBufferLike,
    onWrite?: (address: number, bytes: Uint8Array) => void
  ) {
    if (existingBuffer !== undefined) {
      this.buffer = new Uint8Array(existingBuffer);
    } else {
      this.buffer = new Uint8Array(byteLength);
    }
    this.view = new DataView(this.buffer.buffer, this.buffer.byteOffset, this.buffer.byteLength);
    if (onWrite !== undefined) {
      this.onWrite = onWrite;
    }
  }

  get byteLength(): number {
    return this.buffer.byteLength;
  }

  get backingBuffer(): ArrayBufferLike {
    return this.buffer.buffer;
  }

  applySnapshot(snapshot: Uint8Array): void {
    if (snapshot.byteLength !== this.buffer.byteLength) {
      this.buffer = new Uint8Array(snapshot.byteLength);
      this.view = new DataView(this.buffer.buffer);
    }
    this.buffer.set(snapshot);
    this.notifyWatchers();
  }

  notifyWatchers(): void {
    for (const watcher of this.watchers) {
      const current = this.readByWidth(watcher.address, watcher.width);
      if (current !== watcher.lastValue) {
        const prev = watcher.lastValue;
        watcher.lastValue = current;
        watcher.callback(current, prev, watcher.address);
      }
    }
  }

  readU8(address: number): number {
    if (address < 0 || address >= this.buffer.byteLength) {
      return 0;
    }
    return this.buffer[address] ?? 0;
  }

  readU16(address: number): number {
    if (address < 0 || address + 2 > this.buffer.byteLength) {
      return 0;
    }
    return this.view.getUint16(address, true);
  }

  readU32(address: number): number {
    if (address < 0 || address + 4 > this.buffer.byteLength) {
      return 0;
    }
    return this.view.getUint32(address, true);
  }

  readSlice(address: number, length: number): Uint8Array {
    const start = Math.max(0, Math.min(this.buffer.byteLength, address));
    const end = Math.max(start, Math.min(this.buffer.byteLength, start + length));
    return this.buffer.slice(start, end);
  }

  writeU8(address: number, value: number): void {
    if (address < 0 || address >= this.buffer.byteLength) {
      return;
    }
    const byte = value & 0xff;
    this.buffer[address] = byte;
    this.onWrite?.(address, new Uint8Array([byte]));
  }

  writeU16(address: number, value: number): void {
    if (address < 0 || address + 2 > this.buffer.byteLength) {
      return;
    }
    this.view.setUint16(address, value & 0xffff, true);
    this.onWrite?.(address, this.buffer.slice(address, address + 2));
  }

  writeU32(address: number, value: number): void {
    if (address < 0 || address + 4 > this.buffer.byteLength) {
      return;
    }
    this.view.setUint32(address, value >>> 0, true);
    this.onWrite?.(address, this.buffer.slice(address, address + 4));
  }

  watch(
    address: number,
    width: MemoryWidth,
    callback: (nextValue: number, prevValue: number, address: number) => void
  ): MemoryWatchHandle {
    const entry: WatchEntry = {
      address,
      width,
      callback,
      lastValue: this.readByWidth(address, width),
    };
    this.watchers.add(entry);
    return {
      address,
      width,
      dispose: () => {
        this.watchers.delete(entry);
      },
    };
  }

  scan(predicate: (value: number, address: number) => boolean, width: MemoryWidth = 1): number[] {
    const hits: number[] = [];
    const limit = this.buffer.byteLength - width;
    for (let addr = 0; addr <= limit; addr += width) {
      const value = this.readByWidth(addr, width);
      if (predicate(value, addr)) {
        hits.push(addr);
      }
    }
    return hits;
  }

  private readByWidth(address: number, width: MemoryWidth): number {
    if (width === 1) return this.readU8(address);
    if (width === 2) return this.readU16(address);
    return this.readU32(address);
  }
}
