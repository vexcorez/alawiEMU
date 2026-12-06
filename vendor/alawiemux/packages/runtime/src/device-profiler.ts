import type { DeviceProfile, PerformanceMode, PerformanceTier, ShaderId } from '@alawiemux/types';

export interface HardwareProbeSignals {
  readonly cpuCores: number;
  readonly deviceMemoryGb: number | null;
  readonly devicePixelRatio: number;
  readonly gpuTier: 'webgpu' | 'webgl2' | 'canvas2d';
  readonly gpuRenderer: string | null;
  readonly maxTextureSize: number;
  readonly crossOriginIsolated: boolean;
  readonly isTouchDevice: boolean;
  readonly reducedMotion: boolean;
  readonly batterySaverHint: boolean;
}

const SOFTWARE_GPU_PATTERN = /(swiftshader|llvmpipe|software|basic render|angle.*mesa.*soft)/i;
const LOW_END_GPU_PATTERN =
  /(mali-4|mali-t|adreno \(tm\) [2345]|powervr|intel\(r\) hd graphics [2345]|uhd 600)/i;

function probeGpuCapabilities(): {
  readonly gpuTier: 'webgpu' | 'webgl2' | 'canvas2d';
  readonly gpuRenderer: string | null;
  readonly maxTextureSize: number;
} {
  const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
  if (typeof document === 'undefined') {
    return {
      gpuTier: hasWebGpu ? 'webgpu' : 'canvas2d',
      gpuRenderer: null,
      maxTextureSize: 4096,
    };
  }

  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    const gl = probeCanvas.getContext('webgl2');
    if (gl === null) {
      return {
        gpuTier: hasWebGpu ? 'webgpu' : 'canvas2d',
        gpuRenderer: null,
        maxTextureSize: 2048,
      };
    }

    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
    let gpuRenderer: string | null = null;
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo !== null) {
      const rawRenderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
      if (typeof rawRenderer === 'string' && rawRenderer.length > 0) {
        gpuRenderer = rawRenderer;
      }
    }

    const loseCtx = gl.getExtension('WEBGL_lose_context');
    loseCtx?.loseContext();

    return {
      gpuTier: hasWebGpu ? 'webgpu' : 'webgl2',
      gpuRenderer,
      maxTextureSize,
    };
  } catch {
    return {
      gpuTier: hasWebGpu ? 'webgpu' : 'canvas2d',
      gpuRenderer: null,
      maxTextureSize: 2048,
    };
  }
}

export function probeHardwareSignals(): HardwareProbeSignals {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          readonly deviceMemory?: number;
          readonly connection?: { readonly saveData?: boolean };
        })
      : null;

  const cpuCores =
    typeof nav?.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
      ? nav.hardwareConcurrency
      : 4;
  const deviceMemoryGb =
    typeof nav?.deviceMemory === 'number' && nav.deviceMemory > 0 ? nav.deviceMemory : null;
  const devicePixelRatio =
    typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number'
      ? Math.max(1, window.devicePixelRatio)
      : 1;

  const isTouchDevice =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(pointer: coarse)').matches || (nav?.maxTouchPoints ?? 0) > 0);

  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const batterySaverHint = Boolean(nav?.connection?.saveData) || reducedMotion;
  const isolated =
    typeof crossOriginIsolated !== 'undefined' &&
    crossOriginIsolated &&
    typeof SharedArrayBuffer !== 'undefined';

  const gpu = probeGpuCapabilities();

  return {
    cpuCores,
    deviceMemoryGb,
    devicePixelRatio,
    gpuTier: gpu.gpuTier,
    gpuRenderer: gpu.gpuRenderer,
    maxTextureSize: gpu.maxTextureSize,
    crossOriginIsolated: isolated,
    isTouchDevice,
    reducedMotion,
    batterySaverHint,
  };
}

function resolveDetectedTier(signals: HardwareProbeSignals): PerformanceTier {
  const isSoftwareGpu =
    signals.gpuRenderer !== null && SOFTWARE_GPU_PATTERN.test(signals.gpuRenderer);
  const isBudgetGpu = signals.gpuRenderer !== null && LOW_END_GPU_PATTERN.test(signals.gpuRenderer);

  let lowSignals = 0;
  if (signals.cpuCores <= 4) lowSignals += 1;
  if (signals.cpuCores <= 2) lowSignals += 2;
  if (signals.deviceMemoryGb !== null && signals.deviceMemoryGb <= 4) lowSignals += 2;
  if (signals.deviceMemoryGb !== null && signals.deviceMemoryGb <= 2) lowSignals += 2;
  if (signals.gpuTier === 'canvas2d' || signals.maxTextureSize <= 2048) lowSignals += 2;
  if (isSoftwareGpu || isBudgetGpu) lowSignals += 2;
  if (signals.batterySaverHint) lowSignals += 1;

  if (lowSignals >= 3) {
    return 'low-end';
  }

  const highHardware =
    signals.cpuCores >= 8 &&
    (signals.deviceMemoryGb === null || signals.deviceMemoryGb >= 8) &&
    signals.gpuTier !== 'canvas2d' &&
    signals.maxTextureSize >= 8192 &&
    !signals.batterySaverHint &&
    !isSoftwareGpu &&
    !isBudgetGpu;

  if (highHardware) {
    return 'high-performance';
  }
  return 'balanced';
}

function mapModeToTier(mode: PerformanceMode, detected: PerformanceTier): PerformanceTier {
  if (mode === 'low-end') return 'low-end';
  if (mode === 'balanced') return 'balanced';
  if (mode === 'high') return 'high-performance';
  return detected;
}

export function classifyDeviceProfile(
  signals: HardwareProbeSignals,
  mode: PerformanceMode = 'auto'
): DeviceProfile {
  const detectedTier = resolveDetectedTier(signals);
  const effectiveTier = mapModeToTier(mode, detectedTier);
  const lowRamDevice = signals.deviceMemoryGb !== null && signals.deviceMemoryGb <= 4;

  const isLowEnd = effectiveTier === 'low-end';
  const isHigh = effectiveTier === 'high-performance';

  const maxDpr = isLowEnd
    ? 1.0
    : isHigh
      ? Math.min(signals.devicePixelRatio, 2.0)
      : Math.min(signals.devicePixelRatio, 1.5);

  const maxFrameSkip: 0 | 1 | 2 = isLowEnd ? 2 : isHigh ? 0 : 1;

  const enableRewind = !isLowEnd && !lowRamDevice;
  const maxRewindFrames = !enableRewind ? 0 : isHigh ? 300 : 180;

  const vfsCacheCapBytes =
    isLowEnd || lowRamDevice ? 16 * 1024 * 1024 : isHigh ? 128 * 1024 * 1024 : 64 * 1024 * 1024;

  const defaultShader: ShaderId = 'sharp-integer';
  const native3dScale: 1 | 2 = isHigh && !signals.isTouchDevice ? 2 : 1;
  const preferWebGpu = !isLowEnd && signals.gpuTier === 'webgpu';

  return {
    detectedTier,
    effectiveTier,
    mode,
    cpuCores: signals.cpuCores,
    deviceMemoryGb: signals.deviceMemoryGb,
    devicePixelRatio: signals.devicePixelRatio,
    maxDpr,
    gpuTier: signals.gpuTier,
    gpuRenderer: signals.gpuRenderer,
    maxTextureSize: signals.maxTextureSize,
    crossOriginIsolated: signals.crossOriginIsolated,
    isTouchDevice: signals.isTouchDevice,
    reducedMotion: signals.reducedMotion,
    batterySaverHint: signals.batterySaverHint,
    maxFrameSkip,
    enableRewind,
    maxRewindFrames,
    vfsCacheCapBytes,
    defaultShader,
    native3dScale,
    preferWebGpu,
  };
}

export class DeviceProfiler {
  private readonly signals: HardwareProbeSignals;
  private mode: PerformanceMode;
  private cached: DeviceProfile;

  constructor(initialMode: PerformanceMode = 'auto', signals?: HardwareProbeSignals) {
    this.signals = signals ?? probeHardwareSignals();
    this.mode = initialMode;
    this.cached = classifyDeviceProfile(this.signals, this.mode);
  }

  getProfile(): DeviceProfile {
    return this.cached;
  }

  setMode(mode: PerformanceMode): DeviceProfile {
    this.mode = mode;
    this.cached = classifyDeviceProfile(this.signals, this.mode);
    return this.cached;
  }
}

export function probeDeviceProfile(mode: PerformanceMode = 'auto'): DeviceProfile {
  return classifyDeviceProfile(probeHardwareSignals(), mode);
}
