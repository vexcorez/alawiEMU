import type { SystemId } from './systems';

export type EngineState = 'empty' | 'loading' | 'running' | 'paused' | 'error';

export type TransportMode = 'shared-array-buffer' | 'transferable';

export type RendererBackend = 'webgpu' | 'webgl2' | 'canvas2d';

export type ShaderId = 'sharp-integer' | 'crt-aperture' | 'lcd-grid';

export type AspectMode = 'native' | '4:3' | '16:9' | 'fill';

export type PerformanceTier = 'low-end' | 'balanced' | 'high-performance';

export type PerformanceMode = 'auto' | 'low-end' | 'balanced' | 'high';

export type WatermarkMode = 'boot-only' | 'always' | 'hidden';

export type FastForwardSpeed = 1 | 2 | 3;

export interface DeviceProfile {
  readonly detectedTier: PerformanceTier;
  readonly effectiveTier: PerformanceTier;
  readonly mode: PerformanceMode;
  readonly cpuCores: number;
  readonly deviceMemoryGb: number | null;
  readonly devicePixelRatio: number;
  readonly maxDpr: number;
  readonly gpuTier: 'webgpu' | 'webgl2' | 'canvas2d';
  readonly gpuRenderer: string | null;
  readonly maxTextureSize: number;
  readonly crossOriginIsolated: boolean;
  readonly isTouchDevice: boolean;
  readonly reducedMotion: boolean;
  readonly batterySaverHint: boolean;
  readonly maxFrameSkip: 0 | 1 | 2;
  readonly enableRewind: boolean;
  readonly maxRewindFrames: number;
  readonly vfsCacheCapBytes: number;
  readonly defaultShader: ShaderId;
  readonly native3dScale: 1 | 2;
  readonly preferWebGpu: boolean;
}

export interface CheatCodeEntry {
  readonly id: string;
  readonly description: string;
  readonly code: string;
  readonly enabled: boolean;
  readonly createdAt: string;
}

export interface CoreCacheSummary {
  readonly cachedCores: number;
  readonly totalCores: number;
  readonly essentialCached: number;
  readonly essentialTotal: number;
  readonly cachedBytes: number;
  readonly cachedCoreNames: readonly string[];
  readonly preloading: boolean;
  readonly activeCoreName: string | null;
  readonly progressRatio: number;
}

export interface VideoFrameDescriptor {
  readonly width: number;
  readonly height: number;
  readonly frameIndex: number;
  readonly timestampMs: number;
}

export interface RuntimeTelemetry {
  readonly fps: number;
  readonly frameTimeMs: number;
  readonly targetHz: number;
  readonly audioBufferFill: number;
  readonly audioRateAdjust: number;
  readonly vfsHitRatio: number;
  readonly vfsCachedBytes: number;
  readonly vfsCacheCapBytes: number;
  readonly vfsPagesRead: number;
  readonly vfsBackend: 'opfs' | 'indexeddb' | 'memory';
  readonly rendererBackend: RendererBackend;
  readonly transportMode: TransportMode;
  readonly activeShader: ShaderId;
  readonly frameCount: number;
  readonly rewindFramesBuffered: number;
  readonly sramDirty: boolean;
  readonly guestRamBytes: number;
  readonly deviceMemoryGb: number | null;
}

export interface SaveStateSlot {
  readonly slot: number;
  readonly cartridgeSha256: string;
  readonly systemId: SystemId;
  readonly createdAt: string;
  readonly byteLength: number;
  readonly frameCount: number;
  readonly label: string;
  readonly payload: Uint8Array;
  readonly thumbnailDataUrl?: string;
}

export interface DiscDescriptor {
  readonly index: number;
  readonly label: string;
  readonly fileName: string;
  readonly byteLength: number;
}

export const INPUT_BIT = {
  UP: 1 << 0,
  DOWN: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  A: 1 << 4,
  B: 1 << 5,
  X: 1 << 6,
  Y: 1 << 7,
  L: 1 << 8,
  R: 1 << 9,
  START: 1 << 10,
  SELECT: 1 << 11,
  L2: 1 << 12,
  R2: 1 << 13,
  L3: 1 << 14,
  R3: 1 << 15,
} as const;

export type InputBitName = keyof typeof INPUT_BIT;

export interface PointerTouchState {
  readonly active: boolean;
  readonly normX: number;
  readonly normY: number;
}

export interface EngineError {
  readonly code:
    | 'MISSING_BIOS'
    | 'CORRUPT_HEADER'
    | 'UNSUPPORTED_SYSTEM'
    | 'CORE_UNAVAILABLE'
    | 'OPFS_QUOTA_EXCEEDED'
    | 'WORKER_FAULT'
    | 'RENDERER_INIT_FAILED'
    | 'INVALID_STATE';
  readonly message: string;
  readonly detail?: string;
}
