import { computeDynamicRateRatio, LockFreeAudioRingBuffer } from './ring-buffer';
import { AUDIO_WORKLET_PROCESSOR_SOURCE } from './worklet-processor';

export interface AudioTelemetry {
  readonly sampleRate: number;
  readonly fillRatio: number;
  readonly rateAdjust: number;
  readonly muted: boolean;
  readonly workletActive: boolean;
}

export class AudioOutputEngine {
  private readonly ring: LockFreeAudioRingBuffer;
  private context: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private workletBlobUrl: string | null = null;
  private muted = false;
  private volume = 0.35;
  private estimatedFill = 0.5;

  constructor(capacityFrames = 8192) {
    this.ring = new LockFreeAudioRingBuffer(capacityFrames);
  }

  get sharedRingBuffer(): ArrayBufferLike | null {
    return this.ring.shared ? this.ring.buffer : null;
  }

  async initialize(): Promise<void> {
    if (this.context !== null || typeof window === 'undefined') {
      return;
    }

    const AudioCtx =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx === undefined) {
      return;
    }

    try {
      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : this.volume;
      gain.connect(ctx.destination);

      this.context = ctx;
      this.gainNode = gain;

      if (ctx.audioWorklet !== undefined) {
        const blob = new Blob([AUDIO_WORKLET_PROCESSOR_SOURCE], { type: 'application/javascript' });
        this.workletBlobUrl = URL.createObjectURL(blob);
        await ctx.audioWorklet.addModule(this.workletBlobUrl);

        const node = new AudioWorkletNode(ctx, 'alawi-drc-processor', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: {
            capacityFrames: this.ring.capacityFrames,
            sharedBuffer: this.ring.shared ? this.ring.buffer : undefined,
          },
        });
        node.connect(gain);
        this.workletNode = node;
      }
    } catch {
      // Headless browsers or autoplay-blocked contexts keep running silently until resumed.
    }
  }

  async resume(): Promise<void> {
    if (this.context === null) {
      await this.initialize();
    }
    if (this.context !== null && this.context.state === 'suspended') {
      try {
        await this.context.resume();
      } catch {
        // Ignore gesture-required errors until explicit user interaction.
      }
    }
  }

  pushStereoSamples(interleaved: Float32Array): void {
    if (this.ring.shared) {
      this.ring.writeStereo(interleaved);
      this.estimatedFill = this.ring.getFillRatio();
      return;
    }

    if (this.workletNode !== null) {
      const transferCopy = new Float32Array(interleaved);
      this.workletNode.port.postMessage(transferCopy, [transferCopy.buffer]);
      const targetFrames = Math.floor(interleaved.length / 2);
      this.estimatedFill = Math.max(0.25, Math.min(0.75, 0.5 + (targetFrames - 800) / 8192));
      return;
    }

    this.ring.writeStereo(interleaved);
    this.estimatedFill = this.ring.getFillRatio();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.gainNode !== null) {
      this.gainNode.gain.value = muted ? 0 : this.volume;
    }
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.gainNode !== null && !this.muted) {
      this.gainNode.gain.value = this.volume;
    }
  }

  getTelemetry(): AudioTelemetry {
    const fillRatio = this.ring.shared ? this.ring.getFillRatio() : this.estimatedFill;
    return {
      sampleRate: this.context?.sampleRate ?? 48_000,
      fillRatio,
      rateAdjust: computeDynamicRateRatio(fillRatio),
      muted: this.muted,
      workletActive: this.workletNode !== null,
    };
  }

  async destroy(): Promise<void> {
    this.workletNode?.disconnect();
    this.gainNode?.disconnect();
    this.workletNode = null;
    this.gainNode = null;

    if (this.workletBlobUrl !== null) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }
    if (this.context !== null) {
      try {
        await this.context.close();
      } catch {
        // Ignore already-closed AudioContext.
      }
      this.context = null;
    }
    this.ring.reset();
  }
}
