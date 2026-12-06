import type { SystemId } from '@alawiemux/types';

export interface CoreExecutionInstance {
  readonly systemId: SystemId;
  readonly width: number;
  readonly height: number;
  readonly targetHz: number;
  readonly ram: Uint8Array;
  readonly sram: Uint8Array;
  readonly framebuffer: Uint8ClampedArray;
  stepFrame(inputMask: number, touchActive: boolean, touchX: number, touchY: number): Float32Array;
  reset(): void;
  serializeState(): Uint8Array;
  deserializeState(state: Uint8Array): void;
  isSramDirty(): boolean;
  clearSramDirty(): void;
}
