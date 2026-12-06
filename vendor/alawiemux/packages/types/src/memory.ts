export type MemoryWidth = 1 | 2 | 4;

export interface MemoryRegion {
  readonly id: string;
  readonly baseAddress: number;
  readonly byteLength: number;
  readonly writable: boolean;
}

export interface MemoryWatchHandle {
  readonly address: number;
  readonly width: MemoryWidth;
  dispose(): void;
}

export interface MemoryScanHit {
  readonly address: number;
  readonly value: number;
  readonly previousValue: number;
}

export interface FreezeEntry {
  readonly address: number;
  readonly width: MemoryWidth;
  readonly value: number;
  readonly label: string;
  readonly enabled: boolean;
}

export interface GuestMemoryBus {
  readonly byteLength: number;
  readU8(address: number): number;
  readU16(address: number): number;
  readU32(address: number): number;
  readSlice(address: number, length: number): Uint8Array;
  writeU8(address: number, value: number): void;
  writeU16(address: number, value: number): void;
  writeU32(address: number, value: number): void;
  watch(
    address: number,
    width: MemoryWidth,
    callback: (nextValue: number, prevValue: number, address: number) => void
  ): MemoryWatchHandle;
  scan(predicate: (value: number, address: number) => boolean, width?: MemoryWidth): number[];
}
