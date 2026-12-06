import type { PointerTouchState } from '@alawiemux/types';

// Slot layout inside SharedInputMemory (6 Int32 words = 24 bytes):
// [0] digital button bitmask (INPUT_BIT)
// [1] left stick X (-32767..32767)
// [2] left stick Y (-32767..32767)
// [3] touch active flag (0 or 1)
// [4] touch X normalized (0..10000)
// [5] touch Y normalized (0..10000)
const SLOT_COUNT = 6;

export class SharedInputState {
  readonly buffer: ArrayBufferLike;
  readonly shared: boolean;
  private readonly words: Int32Array;

  constructor(existingBuffer?: ArrayBufferLike) {
    const byteLength = SLOT_COUNT * Int32Array.BYTES_PER_ELEMENT;
    if (existingBuffer !== undefined) {
      this.buffer = existingBuffer;
      this.shared =
        typeof SharedArrayBuffer !== 'undefined' && existingBuffer instanceof SharedArrayBuffer;
    } else if (
      typeof SharedArrayBuffer !== 'undefined' &&
      typeof crossOriginIsolated !== 'undefined' &&
      crossOriginIsolated
    ) {
      this.buffer = new SharedArrayBuffer(byteLength);
      this.shared = true;
    } else {
      this.buffer = new ArrayBuffer(byteLength);
      this.shared = false;
    }
    this.words = new Int32Array(this.buffer, 0, SLOT_COUNT);
  }

  getMask(): number {
    return this.load(0);
  }

  setMask(mask: number): void {
    this.store(0, mask | 0);
  }

  pressBit(bit: number): number {
    const next = this.load(0) | bit | 0;
    this.store(0, next);
    return next;
  }

  releaseBit(bit: number): number {
    const next = (this.load(0) & ~bit) | 0;
    this.store(0, next);
    return next;
  }

  setAnalog(xNorm: number, yNorm: number, deadzone = 0.14): void {
    const mag = Math.hypot(xNorm, yNorm);
    if (mag < deadzone) {
      this.store(1, 0);
      this.store(2, 0);
      return;
    }
    const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
    const nx = (xNorm / mag) * scaled;
    const ny = (yNorm / mag) * scaled;
    this.store(1, Math.round(nx * 32767));
    this.store(2, Math.round(ny * 32767));
  }

  getAnalog(): { readonly x: number; readonly y: number } {
    return {
      x: this.load(1) / 32767,
      y: this.load(2) / 32767,
    };
  }

  setTouch(active: boolean, normX: number, normY: number): void {
    this.store(3, active ? 1 : 0);
    this.store(4, Math.round(Math.max(0, Math.min(1, normX)) * 10000));
    this.store(5, Math.round(Math.max(0, Math.min(1, normY)) * 10000));
  }

  getTouch(): PointerTouchState {
    return {
      active: this.load(3) === 1,
      normX: this.load(4) / 10000,
      normY: this.load(5) / 10000,
    };
  }

  clear(): void {
    for (let i = 0; i < SLOT_COUNT; i += 1) {
      this.store(i, 0);
    }
  }

  private load(index: number): number {
    return this.shared ? Atomics.load(this.words, index) : (this.words[index] ?? 0);
  }

  private store(index: number, value: number): void {
    if (this.shared) {
      Atomics.store(this.words, index, value);
    } else {
      this.words[index] = value;
    }
  }
}
