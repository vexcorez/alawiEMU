// Control header occupies 2 Int32 slots: [0] = writeFrameIndex, [1] = readFrameIndex.
// Audio frames are interleaved stereo Float32 samples (2 floats per frame).
const HEADER_INT32_COUNT = 2;
const HEADER_BYTE_LENGTH = HEADER_INT32_COUNT * Int32Array.BYTES_PER_ELEMENT;
export const MAX_DRC_SKEW = 0.005;

export function computeDynamicRateRatio(bufferFillRatio: number): number {
  const clamped = Math.max(0, Math.min(1, bufferFillRatio));
  const error = clamped - 0.5;
  return 1 + error * 2 * MAX_DRC_SKEW;
}

export class LockFreeAudioRingBuffer {
  readonly capacityFrames: number;
  readonly shared: boolean;
  readonly buffer: ArrayBufferLike;
  private readonly header: Int32Array;
  private readonly samples: Float32Array;

  constructor(capacityFrames = 8192, existingBuffer?: ArrayBufferLike) {
    this.capacityFrames = capacityFrames;
    const totalBytes = HEADER_BYTE_LENGTH + capacityFrames * 2 * Float32Array.BYTES_PER_ELEMENT;

    if (existingBuffer !== undefined) {
      this.buffer = existingBuffer;
      this.shared =
        typeof SharedArrayBuffer !== 'undefined' && existingBuffer instanceof SharedArrayBuffer;
    } else if (
      typeof SharedArrayBuffer !== 'undefined' &&
      typeof crossOriginIsolated !== 'undefined' &&
      crossOriginIsolated
    ) {
      this.buffer = new SharedArrayBuffer(totalBytes);
      this.shared = true;
    } else {
      this.buffer = new ArrayBuffer(totalBytes);
      this.shared = false;
    }

    this.header = new Int32Array(this.buffer, 0, HEADER_INT32_COUNT);
    this.samples = new Float32Array(this.buffer, HEADER_BYTE_LENGTH, capacityFrames * 2);
  }

  writeStereo(interleaved: Float32Array): number {
    const framesToWrite = Math.floor(interleaved.length / 2);
    if (framesToWrite === 0) {
      return 0;
    }

    const writeIdx = this.loadHeader(0);
    const readIdx = this.loadHeader(1);
    const used = (writeIdx - readIdx + this.capacityFrames) % this.capacityFrames;
    const free = this.capacityFrames - 1 - used;
    const actualFrames = Math.min(framesToWrite, free);

    for (let i = 0; i < actualFrames; i += 1) {
      const dst = ((writeIdx + i) % this.capacityFrames) * 2;
      const src = i * 2;
      this.samples[dst] = interleaved[src] ?? 0;
      this.samples[dst + 1] = interleaved[src + 1] ?? 0;
    }

    const nextWrite = (writeIdx + actualFrames) % this.capacityFrames;
    this.storeHeader(0, nextWrite);
    return actualFrames;
  }

  readStereo(outLeft: Float32Array, outRight: Float32Array): number {
    const requested = Math.min(outLeft.length, outRight.length);
    const writeIdx = this.loadHeader(0);
    const readIdx = this.loadHeader(1);
    const available = (writeIdx - readIdx + this.capacityFrames) % this.capacityFrames;
    const count = Math.min(requested, available);

    for (let i = 0; i < count; i += 1) {
      const src = ((readIdx + i) % this.capacityFrames) * 2;
      outLeft[i] = this.samples[src] ?? 0;
      outRight[i] = this.samples[src + 1] ?? 0;
    }

    for (let i = count; i < requested; i += 1) {
      outLeft[i] = 0;
      outRight[i] = 0;
    }

    const nextRead = (readIdx + count) % this.capacityFrames;
    this.storeHeader(1, nextRead);
    return count;
  }

  getAvailableFrames(): number {
    const writeIdx = this.loadHeader(0);
    const readIdx = this.loadHeader(1);
    return (writeIdx - readIdx + this.capacityFrames) % this.capacityFrames;
  }

  getFillRatio(): number {
    return this.getAvailableFrames() / Math.max(1, this.capacityFrames - 1);
  }

  reset(): void {
    this.storeHeader(0, 0);
    this.storeHeader(1, 0);
  }

  private loadHeader(index: 0 | 1): number {
    if (this.shared) {
      return Atomics.load(this.header, index);
    }
    return this.header[index] ?? 0;
  }

  private storeHeader(index: 0 | 1, value: number): void {
    if (this.shared) {
      Atomics.store(this.header, index, value);
    } else {
      this.header[index] = value;
    }
  }
}
