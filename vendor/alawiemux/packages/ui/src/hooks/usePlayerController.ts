import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlawiEMUx, type CartridgeLoadInput } from '@alawiemux/sdk';
import type {
  CartridgeFingerprint,
  CoreCacheSummary,
  DeviceProfile,
  EngineError,
  EngineState,
  FastForwardSpeed,
  PerformanceMode,
  SaveStateSlot,
  ShaderId,
  WatermarkMode,
} from '@alawiemux/types';
import type { HomebrewCartridgeEntry } from '../catalog/homebrewCatalog';
import type { PlayerAspectChoice } from '../types';
import { useDeviceTouchDetection } from './useDeviceTouchDetection';
import { useTouchLayoutState } from './useTouchLayoutState';

export interface PlayerControllerInit {
  readonly initialShader?: ShaderId;
  readonly initialAspect?: PlayerAspectChoice;
  readonly performanceMode?: PerformanceMode;
  readonly watermark?: WatermarkMode;
  readonly rom?: CartridgeLoadInput;
  readonly autoStartDemo?: boolean;
  readonly onEngineReady?: (engine: AlawiEMUx) => void;
  readonly onCartridgeLoaded?: (fingerprint: CartridgeFingerprint) => void;
  readonly onStateChange?: (state: EngineState) => void;
}

export function usePlayerController(init: PlayerControllerInit) {
  const engine = useMemo(
    () =>
      new AlawiEMUx({
        ...(init.initialShader !== undefined ? { initialShader: init.initialShader } : {}),
        ...(init.performanceMode !== undefined ? { performanceMode: init.performanceMode } : {}),
        ...(init.watermark !== undefined ? { watermark: init.watermark } : {}),
      }),
    []
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const libretroHostRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(false);
  const autoLoadedRef = useRef(false);
  const lastRomPropRef = useRef<CartridgeLoadInput | undefined>(undefined);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const [engineState, setEngineState] = useState<EngineState>('empty');
  const [fingerprint, setFingerprint] = useState<CartridgeFingerprint | null>(null);
  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile>(() =>
    engine.getDeviceProfile()
  );
  const [performanceMode, setPerformanceModeState] = useState<PerformanceMode>(
    () => init.performanceMode ?? 'auto'
  );
  const [watermarkMode, setWatermarkModeState] = useState<WatermarkMode>(
    () => init.watermark ?? 'boot-only'
  );
  const [activeShader, setActiveShader] = useState<ShaderId>(
    () => init.initialShader ?? engine.getDeviceProfile().defaultShader
  );
  const [aspectMode, setAspectMode] = useState<PlayerAspectChoice>(
    () => init.initialAspect ?? 'native'
  );
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [muted, setMuted] = useState(false);
  const [volume, setVolumeState] = useState(0.85);
  const [fastForwardSpeed, setFastForwardSpeedState] = useState<FastForwardSpeed>(1);
  const [saveSlots, setSaveSlots] = useState<readonly SaveStateSlot[]>([]);
  const [mountedBios, setMountedBios] = useState<readonly string[]>([]);
  const [error, setError] = useState<EngineError | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [bootingLabel, setBootingLabel] = useState<string | null>(null);
  const [bootSplashNonce, setBootSplashNonce] = useState(0);
  const [coreCache, setCoreCache] = useState<CoreCacheSummary>(() => engine.preloader.getSummary());
  const [isPortrait, setIsPortrait] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((cur) => (cur === message ? null : cur)), 2400);
  }, []);

  const isTouchDevice = useDeviceTouchDetection();
  const touch = useTouchLayoutState(notify);

  useEffect(() => {
    const onResize = () => setIsPortrait(window.innerHeight > window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const unsubs = [
      engine.on('stateChange', ({ state }) => {
        setEngineState(state);
        init.onStateChange?.(state);
      }),
      engine.on('cartridgeLoaded', (fp) => {
        setFingerprint(fp);
        setSaveSlots(engine.listSaveSlots());
        touch.loadForSystem(fp.systemId);
        setFastForwardSpeedState(1);
        setBootSplashNonce((n) => n + 1);
        setError(null);
        init.onCartridgeLoaded?.(fp);
      }),
      engine.on('saveStateWritten', () => setSaveSlots(engine.listSaveSlots())),
      engine.on('shaderChanged', ({ shader }) => setActiveShader(shader)),
      engine.on('error', (err) => setError(err)),
    ];
    const unsubPreloader = engine.preloader.subscribe((summary) => setCoreCache(summary));
    void engine.preloader.inspectCache().then((summary) => {
      setCoreCache(summary);
      if (summary.essentialCached < summary.essentialTotal) {
        void engine.preloader.preloadEssential();
      }
    });

    if (canvasRef.current !== null && !mountedRef.current) {
      mountedRef.current = true;
      void engine.mount(canvasRef.current, libretroHostRef.current).then(() => {
        init.onEngineReady?.(engine);
      });
    }

    return () => {
      unsubs.forEach((u) => u());
      unsubPreloader();
      void wakeLockRef.current?.release().catch(() => undefined);
      void engine.destroy();
    };
  }, [engine]);

  useEffect(() => {
    if (engineState !== 'running' || !isTouchDevice) {
      void wakeLockRef.current?.release().catch(() => undefined);
      wakeLockRef.current = null;
      return;
    }
    const docPolicy = (
      document as Document & {
        featurePolicy?: { allowsFeature?: (name: string) => boolean };
      }
    ).featurePolicy;
    if (docPolicy?.allowsFeature?.('screen-wake-lock') === false) {
      return;
    }
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock !== undefined && wakeLockRef.current === null) {
      void nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          wakeLockRef.current = sentinel;
        })
        .catch(() => undefined);
    }
  }, [engineState, isTouchDevice]);

  const ensureMounted = useCallback(async () => {
    if (canvasRef.current === null) return;
    await engine.mount(canvasRef.current, libretroHostRef.current);
  }, [engine]);

  const loadRomInput = useCallback(
    async (input: CartridgeLoadInput, label?: string) => {
      setError(null);
      setBootingLabel(label ?? (input.kind === 'file' ? input.file.name : input.fileName));
      try {
        await ensureMounted();
        const fp = await engine.loadCartridge(input);
        notify(`Loaded ${fp.internalTitle}`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to load ROM');
      } finally {
        setBootingLabel(null);
      }
    },
    [engine, ensureMounted, notify]
  );

  const bootDemo = useCallback(async () => {
    setError(null);
    setBootingLabel('Built-in Demo Cart');
    try {
      await ensureMounted();
      await engine.loadDemoCartridge();
      notify('Built-in Demo Cart ready');
    } finally {
      setBootingLabel(null);
    }
  }, [engine, ensureMounted, notify]);

  const bootHomebrew = useCallback(
    async (entry: HomebrewCartridgeEntry) => {
      if (entry.romUrl === null) {
        await bootDemo();
        return;
      }
      setError(null);
      setBootingLabel(`Loading ${entry.title} (${entry.systemTag})...`);
      try {
        await ensureMounted();
        const response = await fetch(entry.romUrl);
        if (!response.ok) throw new Error(`Download failed (${response.status})`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        await engine.loadCartridge({ kind: 'bytes', bytes, fileName: entry.fileName });
        notify(`${entry.title} booted`);
      } catch (err) {
        setError({
          code: 'WORKER_FAULT',
          message: `Could not launch ${entry.title}: ${err instanceof Error ? err.message : String(err)}`,
        });
      } finally {
        setBootingLabel(null);
      }
    },
    [bootDemo, engine, ensureMounted, notify]
  );

  useEffect(() => {
    if (init.rom !== undefined && init.rom !== lastRomPropRef.current) {
      lastRomPropRef.current = init.rom;
      void loadRomInput(init.rom);
    } else if (init.autoStartDemo && !autoLoadedRef.current && init.rom === undefined) {
      autoLoadedRef.current = true;
      void bootDemo();
    }
  }, [init.rom, init.autoStartDemo, loadRomInput, bootDemo]);

  const togglePlayPause = useCallback(() => {
    if (engineState === 'running') engine.pause();
    else if (engineState === 'paused') engine.start();
  }, [engine, engineState]);

  const saveSlot = useCallback(
    async (slot: number) => {
      if (fingerprint === null) return;
      try {
        await engine.saveState(slot);
        notify(`Saved to Slot ${slot}`);
      } catch {
        notify(`Could not save Slot ${slot}`);
      }
    },
    [engine, fingerprint, notify]
  );

  const loadSlot = useCallback(
    (slot: number) => {
      notify(engine.loadState(slot) ? `Loaded Slot ${slot}` : `Slot ${slot} is empty`);
    },
    [engine, notify]
  );

  const cycleFastForward = useCallback(() => {
    const next: FastForwardSpeed = fastForwardSpeed === 1 ? 2 : fastForwardSpeed === 2 ? 3 : 1;
    setFastForwardSpeedState(next);
    engine.setFastForwardSpeed(next);
    notify(next === 1 ? 'Normal speed (1x)' : `Fast-forward ${next}x`);
  }, [engine, fastForwardSpeed, notify]);

  const setVolume = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(1, next));
      setVolumeState(clamped);
      engine.setVolume(clamped);
      if (clamped > 0 && muted) {
        setMuted(false);
        engine.setMuted(false);
      }
    },
    [engine, muted]
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engine.setMuted(next);
      return next;
    });
  }, [engine]);

  const selectShader = useCallback(
    (shader: ShaderId) => {
      setActiveShader(shader);
      engine.setShader(shader);
    },
    [engine]
  );

  const cycleShader = useCallback(() => {
    const order: readonly ShaderId[] = ['sharp-integer', 'crt-aperture', 'lcd-grid'];
    selectShader(order[(order.indexOf(activeShader) + 1) % order.length] ?? 'sharp-integer');
  }, [activeShader, selectShader]);

  const setPerformanceMode = useCallback(
    (mode: PerformanceMode) => {
      setPerformanceModeState(mode);
      const nextProfile = engine.setPerformanceMode(mode);
      setDeviceProfile(nextProfile);
      notify(`Performance: ${nextProfile.effectiveTier}`);
    },
    [engine, notify]
  );

  const setWatermarkMode = useCallback(
    (mode: WatermarkMode) => {
      setWatermarkModeState(mode);
      engine.setWatermarkMode(mode);
    },
    [engine]
  );

  const uploadBiosFile = useCallback(
    async (file: File) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      engine.mountBios(file.name, bytes);
      setMountedBios(engine.vfs.listMountedBios().map((entry) => entry.path));
      notify(`Firmware loaded: ${file.name}`);
    },
    [engine, notify]
  );

  const exportBatterySave = useCallback(async () => {
    if (fingerprint === null) return;
    const bytes = await engine.exportSram();
    if (bytes.byteLength === 0) {
      notify('No battery save data yet');
      return;
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fingerprint.fileName.replace(/\.[^.]+$/, '')}.sav`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported .sav file');
  }, [engine, fingerprint, notify]);

  const importBatterySave = useCallback(
    async (file: File) => {
      await engine.importSram(new Uint8Array(await file.arrayBuffer()));
      notify(`Imported ${file.name}`);
    },
    [engine, notify]
  );

  return {
    engine,
    canvasRef,
    libretroHostRef,
    engineState,
    fingerprint,
    deviceProfile,
    performanceMode,
    watermarkMode,
    activeShader,
    aspectMode,
    brightness,
    contrast,
    muted,
    volume,
    fastForwardSpeed,
    saveSlots,
    mountedBios,
    error,
    toast,
    bootingLabel,
    bootSplashNonce,
    coreCache,
    isPortrait,
    isTouchDevice,
    editingTouchLayout: touch.editingTouchLayout,
    touchLayout: touch.touchLayout,
    setAspectMode,
    setBrightness,
    setContrast,
    setEditingTouchLayout: touch.setEditingTouchLayout,
    setPerformanceMode,
    setWatermarkMode,
    selectShader,
    cycleShader,
    togglePlayPause,
    cycleFastForward,
    setVolume,
    toggleMute,
    saveSlot,
    loadSlot,
    loadRomInput,
    bootDemo,
    bootHomebrew,
    updateTouchZone: touch.updateTouchZone,
    setTouchGlobalOpacity: touch.setTouchGlobalOpacity,
    setTouchGlobalScale: touch.setTouchGlobalScale,
    setTouchHaptics: touch.setTouchHaptics,
    resetTouchLayout: () => touch.resetTouchLayout(fingerprint?.systemId ?? 'wasm4'),
    uploadBiosFile,
    exportBatterySave,
    importBatterySave,
    preloadEssentialCores: async () => {
      await engine.preloader.preloadEssential();
      notify('Essential cores cached offline');
    },
    preloadAllCores: async () => {
      await engine.preloader.preloadAll();
      notify('All cores cached offline');
    },
    clearCoreCache: async () => {
      await engine.preloader.clearCache();
      notify('Core cache cleared');
    },
    notify,
    clearError: () => {
      engine.clearError();
      setError(null);
    },
  };
}

export type PlayerController = ReturnType<typeof usePlayerController>;
