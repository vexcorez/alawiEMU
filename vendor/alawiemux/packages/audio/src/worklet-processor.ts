// Self-contained AudioWorkletProcessor source registered via Blob URL so static
// embeds and bundled builds do not require external worklet script hosting.
export const AUDIO_WORKLET_PROCESSOR_SOURCE = `
class AlawiDrcProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = options && options.processorOptions ? options.processorOptions : {};
    this.capacityFrames = opts.capacityFrames || 8192;
    this.useShared = Boolean(opts.sharedBuffer);
    this.fracPhase = 0;
    this.lastL = 0;
    this.lastR = 0;

    if (this.useShared) {
      this.header = new Int32Array(opts.sharedBuffer, 0, 2);
      this.samples = new Float32Array(opts.sharedBuffer, 8, this.capacityFrames * 2);
    } else {
      this.queue = new Float32Array(this.capacityFrames * 2);
      this.writeIdx = 0;
      this.readIdx = 0;
      this.port.onmessage = (event) => {
        const chunk = event.data;
        if (!(chunk instanceof Float32Array)) return;
        const frames = Math.floor(chunk.length / 2);
        for (let i = 0; i < frames; i += 1) {
          const next = (this.writeIdx + 1) % this.capacityFrames;
          if (next === this.readIdx) break;
          this.queue[this.writeIdx * 2] = chunk[i * 2];
          this.queue[this.writeIdx * 2 + 1] = chunk[i * 2 + 1];
          this.writeIdx = next;
        }
      };
    }
  }

  availableFrames() {
    if (this.useShared) {
      const w = Atomics.load(this.header, 0);
      const r = Atomics.load(this.header, 1);
      return (w - r + this.capacityFrames) % this.capacityFrames;
    }
    return (this.writeIdx - this.readIdx + this.capacityFrames) % this.capacityFrames;
  }

  popFrame() {
    if (this.useShared) {
      const w = Atomics.load(this.header, 0);
      const r = Atomics.load(this.header, 1);
      if (w === r) return false;
      this.lastL = this.samples[r * 2];
      this.lastR = this.samples[r * 2 + 1];
      Atomics.store(this.header, 1, (r + 1) % this.capacityFrames);
      return true;
    }
    if (this.writeIdx === this.readIdx) return false;
    this.lastL = this.queue[this.readIdx * 2];
    this.lastR = this.queue[this.readIdx * 2 + 1];
    this.readIdx = (this.readIdx + 1) % this.capacityFrames;
    return true;
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output[1] || output[0];

    const fill = this.availableFrames() / Math.max(1, this.capacityFrames - 1);
    const hostRate = typeof sampleRate === 'number' && sampleRate > 0 ? sampleRate : 48000;
    const rate = (48000 / hostRate) * (1.0 + (fill - 0.5) * 0.015);

    for (let i = 0; i < outL.length; i += 1) {
      this.fracPhase += rate;
      while (this.fracPhase >= 1.0) {
        this.fracPhase -= 1.0;
        if (!this.popFrame()) {
          this.lastL *= 0.96;
          this.lastR *= 0.96;
          break;
        }
      }
      outL[i] = this.lastL;
      outR[i] = this.lastR;
    }
    return true;
  }
}

registerProcessor('alawi-drc-processor', AlawiDrcProcessor);
`;
