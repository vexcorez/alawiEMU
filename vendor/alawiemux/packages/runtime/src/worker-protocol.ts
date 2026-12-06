import type {
  FastForwardSpeed,
  RendererBackend,
  ShaderId,
  SystemId,
  TransportMode,
  WatermarkMode,
} from '@alawiemux/types';

export function detectTransportMode(): TransportMode {
  if (
    typeof crossOriginIsolated !== 'undefined' &&
    crossOriginIsolated &&
    typeof SharedArrayBuffer !== 'undefined'
  ) {
    return 'shared-array-buffer';
  }
  return 'transferable';
}

export type WorkerInboundMessage =
  | {
      readonly type: 'init';
      readonly canvas: OffscreenCanvas;
      readonly shader: ShaderId;
      readonly sharedInputBuffer: ArrayBufferLike | null;
      readonly sharedRamBuffer: ArrayBufferLike | null;
      readonly maxRewindFrames: number;
      readonly maxFrameSkip: 0 | 1 | 2;
      readonly preferWebGpu: boolean;
      readonly watermark: WatermarkMode;
    }
  | {
      readonly type: 'boot';
      readonly systemId: SystemId;
      readonly title: string;
      readonly romHeaderSample: Uint8Array;
      readonly initialSram: Uint8Array | null;
    }
  | { readonly type: 'start' }
  | { readonly type: 'pause' }
  | { readonly type: 'step' }
  | { readonly type: 'reset' }
  | {
      readonly type: 'set-input';
      readonly mask: number;
      readonly touchActive: boolean;
      readonly touchX: number;
      readonly touchY: number;
    }
  | { readonly type: 'set-shader'; readonly shader: ShaderId }
  | {
      readonly type: 'set-perf';
      readonly maxFrameSkip: 0 | 1 | 2;
      readonly maxRewindFrames: number;
    }
  | { readonly type: 'set-speed'; readonly speed: FastForwardSpeed }
  | { readonly type: 'set-watermark'; readonly mode: WatermarkMode }
  | { readonly type: 'resize'; readonly width: number; readonly height: number }
  | { readonly type: 'write-ram'; readonly address: number; readonly bytes: Uint8Array }
  | { readonly type: 'request-save-state'; readonly requestId: number }
  | { readonly type: 'load-save-state'; readonly payload: Uint8Array }
  | { readonly type: 'request-sram'; readonly requestId: number }
  | { readonly type: 'load-sram'; readonly payload: Uint8Array }
  | { readonly type: 'rewind-step' }
  | { readonly type: 'destroy' };

export type WorkerOutboundMessage =
  | {
      readonly type: 'ready';
      readonly rendererBackend: RendererBackend;
      readonly transportMode: TransportMode;
    }
  | {
      readonly type: 'frame-telemetry';
      readonly fps: number;
      readonly frameTimeMs: number;
      readonly frameCount: number;
      readonly rewindFramesBuffered: number;
      readonly sramDirty: boolean;
      readonly guestRamBytes: number;
      readonly ramSnapshot?: Uint8Array;
      readonly audioPcm?: Float32Array;
    }
  | {
      readonly type: 'save-state-reply';
      readonly requestId: number;
      readonly payload: Uint8Array;
      readonly frameCount: number;
    }
  | {
      readonly type: 'sram-reply';
      readonly requestId: number;
      readonly payload: Uint8Array;
    }
  | {
      readonly type: 'error';
      readonly code: 'WORKER_FAULT' | 'RENDERER_INIT_FAILED' | 'INVALID_STATE';
      readonly message: string;
    };
