import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  CloudUpload,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FastForward,
  Gamepad2,
  HardDrive,
  History,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Move,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  Share2,
  Sliders,
  Sparkles,
  Trash2,
  Tv,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AlawiEMUx } from '@alawiemux/sdk';
import { readPokemonPartyFromHeap } from '@alawiemux/plugin-soullink';
import type {
  EngineError,
  FastForwardSpeed,
  PerformanceMode,
  ShaderId,
  SystemId as AlawiSystemId,
  WatermarkMode,
} from '@alawiemux/types';
import {
  TouchPadOverlay,
  useDeviceTouchDetection,
  usePlayerInputs,
  useTouchLayoutState,
} from '@alawiemux/ui';
import { USER_CLOUD_ROM_QUOTA_BYTES, type CloudRomTransferProgress } from '../lib/cloudRomChunker';
import { getBiosStatusForSystem, mountAllStoredBios, type StoredBiosRecord } from '../lib/biosVault';
import {
  getPerGameAutoSave,
  loadAutoSavePrefs,
  resolveAutoSaveEnabled,
  setPerGameAutoSave,
  type PerGameAutoSaveMode,
} from '../lib/autoSavePrefs';
import {
  formatByteSize,
  getPerformancePresetConfig,
  validateCheatCode,
  type PerformancePreset,
  type SaveSlotRecord,
  type ShaderMode,
} from '../lib/emulatorLogic';
import {
  base64ToUint8Array,
  commitSaveSlot,
  commitSaveSlotWithStatus,
  deleteSaveSlot,
  detectDeviceLabel,
  getRomFileOrBinaryWithCloudFallback,
  hydrateSavePayload,
  listCheatsForRom,
  listLocalSaveBackups,
  listSaves,
  pruneExtraAutoSaves,
  putLocalSaveSlot,
  removeCheatRecord,
  saveCheatRecord,
  syncSaveSlotToCloud,
  touchRomLastPlayed,
  uint8ArrayToBase64,
  updateRomSystemId,
  type RomEntry,
} from '../lib/localDb';
import { postGameSession } from '../lib/platformApi';
import {
  DEFAULT_COMPANION_CONFIG,
  type CompanionConfig,
  type CompanionMood,
  type PlatformUser,
  type SaveSlotBackupRecord,
  type SoulLinkEncounter,
  type UserAchievementRecord,
} from '../lib/platformTypes';
import { detectPokemonRom } from '../lib/pokemonRam';
import { playCartridgeBootSound } from '../lib/retroAudio';
import {
  generateUuid,
  getCurrentSupabaseUser,
  publishSupabaseActivityPost,
  type CloudCheatRecord,
} from '../lib/supabase';
import { CONSOLE_SYSTEMS, type CheatFormat, type SystemId } from '../lib/systems';
import type {
  ControllerPortNumber,
  CrowdModifierType,
  PartyMemberPresence,
  PartyRealtimeSession,
} from '../lib/webrtcParty';
import { ControllerTester } from './ControllerTester';
import { DinoSprite } from './DinoSprite';
import {
  ChiptuneOscilloscope,
  PartyCoopPanel,
  RamXRayPanel,
  SoulLinkPanel,
  type FrozenRamEntry,
  type LivePartyMon,
  type RamCandidate,
} from './EmulatorAdvancedPanels';
import { CartridgeInsertFrame, SlideDrawer, TactileButton } from './MotionPrimitives';
import { AnimatedList, HoldButton } from './reactbits';

const BRAND_ICON_SRC = '/brand/rex-mascot.png';

type CommandRailTab = 'saves' | 'couch' | 'soullink' | 'cloud';
type CanvasPopover = 'video' | 'settings' | 'ports' | 'saves' | 'volume' | null;
type ToolsModalTab = 'cheats' | 'xray' | null;
type AspectMode = 'native' | '4:3' | '16:9' | 'stretch';

interface EmulatorStageProps {
  rom: RomEntry;
  roms?: RomEntry[];
  syncingRomId?: string | null;
  performancePreset: PerformancePreset;
  currentUser?: PlatformUser | null;
  companionConfig?: CompanionConfig;
  initialPartyCode?: string | null;
  initialCheckpointBase64?: string | null;
  onChangePreset: (preset: PerformancePreset) => void;
  onBack: () => void;
  onNavigate?: (path: string) => void;
  onTriggerRomUpload?: () => void;
  onLaunchRom?: (rom: RomEntry) => void;
  onSyncRomToCloud?: (rom: RomEntry) => void;
  onDeleteRom?: (rom: RomEntry) => void;
  onRomCached?: () => void;
  onSavesUpdated: () => void;
  onAchievementsUnlocked: (records?: UserAchievementRecord[]) => void;
  onGamepadDetected: () => void;
  onCheatsCountChange: (count: number) => void;
  onRamScanPerformed?: () => void;
  onSoulLinkUpdated?: () => void;
  onPartySessionStarted?: () => void;
  onCheckpointShared?: () => void;
  onCommunityCheatPublished?: () => void;
}

function mapPresetToAlawiMode(preset: PerformancePreset): PerformanceMode {
  if (preset === 'low-end') return 'low-end';
  if (preset === 'crisp') return 'high';
  return 'auto';
}

function mapShaderToAlawi(shader: ShaderMode): ShaderId {
  if (shader === 'crt') return 'crt-aperture';
  if (shader === 'lcd') return 'lcd-grid';
  return 'sharp-integer';
}

function fastChecksum(bytes: Uint8Array): string {
  if (!bytes.length) return '0:0';
  let h1 = 0xdeadbeef ^ bytes.length;
  let h2 = 0x41c6ce57 ^ bytes.length;
  const step = bytes.length > 65536 ? Math.floor(bytes.length / 16384) : 1;
  for (let i = 0; i < bytes.length; i += step) {
    const ch = bytes[i] ?? 0;
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}:${bytes.length}`;
}

function hasMeaningfulBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  const first = bytes[0];
  if (first !== 0 && first !== 255) return true;
  for (let i = 1; i < bytes.length; i += 1) {
    if (bytes[i] !== first) return true;
  }
  return false;
}

function parseAspectNumeric(aspectMode: AspectMode, nativeW: number, nativeH: number): number | null {
  if (aspectMode === 'stretch') return null;
  if (aspectMode === '16:9') return 16 / 9;
  if (aspectMode === '4:3') return 4 / 3;
  return nativeH > 0 ? nativeW / nativeH : 4 / 3;
}

const SessionTimer: React.FC<{ startMs: number }> = React.memo(({ startMs }) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  useEffect(() => {
    setElapsedSec(0);
    const id = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [startMs]);
  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');
  return (
    <span className="text-[11px] text-[#71717A] tabular-nums shrink-0">
      {mins}:{secs}
    </span>
  );
});

const RemoteStreamPipCard: React.FC<{
  streamerId: string;
  label: string;
  stream: MediaStream;
  onStopWatching: (id: string) => void;
}> = ({ streamerId, label, stream, onStopWatching }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);

  return (
    <div className="liquid-glass rounded-xl overflow-hidden w-52 sm:w-60 shadow-2xl">
      <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#F4F4F5] truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] shrink-0" />
          <span className="truncate">{label}</span>
        </div>
        <button
          type="button"
          onClick={() => onStopWatching(streamerId)}
          aria-label={`Stop watching ${label}`}
          className="text-[#A1A1AA] hover:text-white cursor-pointer p-0.5"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </div>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={false}
        className="w-full aspect-video object-contain bg-black"
      />
    </div>
  );
};

export const EmulatorStage: React.FC<EmulatorStageProps> = ({
  rom,
  roms = [],
  syncingRomId = null,
  performancePreset,
  currentUser = null,
  companionConfig = DEFAULT_COMPANION_CONFIG,
  initialPartyCode = null,
  initialCheckpointBase64 = null,
  onChangePreset,
  onBack,
  onNavigate,
  onTriggerRomUpload,
  onLaunchRom,
  onSyncRomToCloud,
  onDeleteRom,
  onRomCached,
  onSavesUpdated,
  onAchievementsUnlocked,
  onGamepadDetected,
  onCheatsCountChange,
  onRamScanPerformed,
  onSoulLinkUpdated,
  onPartySessionStarted,
  onCheckpointShared,
  onCommunityCheatPublished,
}) => {
  const sys = CONSOLE_SYSTEMS[rom.systemId];
  const perfConfig = getPerformancePresetConfig(performancePreset);
  const pokemonProfile = useMemo(
    () => detectPokemonRom(rom.title, rom.systemId),
    [rom.title, rom.systemId]
  );

  const engine = useMemo(
    () =>
      new AlawiEMUx({
        initialShader: mapShaderToAlawi(perfConfig.recommendedShader),
        performanceMode: mapPresetToAlawiMode(performancePreset),
        watermark: 'boot-only',
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Canvas & Spatial HUD State
  const [shader, setShader] = useState<ShaderMode>(perfConfig.recommendedShader);
  const [aspectMode, setAspectMode] = useState<AspectMode>('native');
  const [resolutionScale, setResolutionScale] = useState<1 | 2>(1);
  const [watermarkMode, setWatermarkMode] = useState<WatermarkMode>('boot-only');
  const [storedBios, setStoredBios] = useState<StoredBiosRecord[]>([]);
  const isComputerSystem = ['dos', 'c64', 'c128', 'amiga', 'msx', 'zxspectrum'].includes(rom.systemId);
  const isOpticalSystem = ['psx', 'saturn', 'segacd', '3do', 'pcfx', 'amiga'].includes(rom.systemId);
  const [keyboardCapture, setKeyboardCapture] = useState<boolean>(isComputerSystem);
  const [autoSaveMode, setAutoSaveMode] = useState<PerGameAutoSaveMode>(() =>
    getPerGameAutoSave(rom.romHash)
  );
  const [gamepadTipDismissed, setGamepadTipDismissed] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('alawiemu_gamepad_tip_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const destroyChainRef = useRef<Promise<void>>(Promise.resolve());
  const bootSeqRef = useRef(0);
  const [activePort, setActivePort] = useState<ControllerPortNumber>(1);
  const [showCanvasHud, setShowCanvasHud] = useState(true);
  const [openPopover, setOpenPopover] = useState<CanvasPopover>(null);
  const [toolsModal, setToolsModal] = useState<ToolsModalTab>(null);

  // Command Rail State
  const [railOpen, setRailOpen] = useState(true);
  const [activeRailTab, setActiveRailTab] = useState<CommandRailTab>(
    initialPartyCode ? 'couch' : 'saves'
  );
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Fullscreen & Viewport State
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
  const [mobileHudVisible, setMobileHudVisible] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [sessionStartMs, setSessionStartMs] = useState<number>(() => Date.now());
  const [isPaused, setIsPaused] = useState(false);
  const [fastForwardSpeed, setFastForwardSpeed] = useState<FastForwardSpeed>(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [isPortrait, setIsPortrait] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const [viewportBox, setViewportBox] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  // Boot & Transfer State
  const [bootTheatreVisible, setBootTheatreVisible] = useState(true);
  const [chunkProgress, setChunkProgress] = useState<CloudRomTransferProgress | null>(null);
  const [loadingSaves, setLoadingSaves] = useState(true);

  // Rex PIP State
  const [rexPipVisible, setRexPipVisible] = useState(false);
  const [rexPipMood, setRexPipMood] = useState<CompanionMood>('playing');
  const [rexPipNote, setRexPipNote] = useState<string | null>(null);
  const quickLoadTimestampsRef = useRef<number[]>([]);
  const lastActivityRef = useRef<number>(Date.now());
  const audioSamplesRef = useRef<number[]>([]);

  // RAM X-Ray State
  const [ramCandidates, setRamCandidates] = useState<RamCandidate[]>([]);
  const [ramTotalMatches, setRamTotalMatches] = useState(0);
  const [ramHeapLength, setRamHeapLength] = useState(0);
  const [ramScanning, setRamScanning] = useState(false);
  const [frozenRam, setFrozenRam] = useState<FrozenRamEntry[]>([]);
  const frozenRamRef = useRef<FrozenRamEntry[]>([]);
  frozenRamRef.current = frozenRam;

  // Soul Link & Multi-Stream Couch Play State
  const [liveParty, setLiveParty] = useState<LivePartyMon[]>([]);
  const [ramStatus, setRamStatus] = useState<'reading' | 'waiting' | 'unsupported'>('waiting');
  const [partnerParty, setPartnerParty] = useState<LivePartyMon[]>([]);
  const [activePartyCode, setActivePartyCode] = useState<string>(initialPartyCode || '');
  const [allowCrowdInterference, setAllowCrowdInterference] = useState(true);
  const [activeCrowdEffect, setActiveCrowdEffect] = useState<CrowdModifierType | null>(null);
  const [faintBanner, setFaintBanner] = useState<string | null>(null);
  const [syncedSoulLinkEncounters, setSyncedSoulLinkEncounters] = useState<
    SoulLinkEncounter[] | undefined
  >(undefined);
  const [showPortTester, setShowPortTester] = useState(false);
  const [watchedStreams, setWatchedStreams] = useState<Map<string, MediaStream>>(new Map());
  const [partyMembers, setPartyMembers] = useState<PartyMemberPresence[]>([]);
  const partySessionRef = useRef<PartyRealtimeSession | null>(null);
  const checkpointAppliedRef = useRef(false);
  const prevPartyRef = useRef<LivePartyMon[]>([]);

  // Saves & Cheats State
  const [coreReady, setCoreReady] = useState(false);
  const [savingNow, setSavingNow] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [loadingSlotId, setLoadingSlotId] = useState<string | null>(null);
  const [sharingSlotId, setSharingSlotId] = useState<string | null>(null);
  const [exitingWithSave, setExitingWithSave] = useState(false);
  const [lastAutoSyncAt, setLastAutoSyncAt] = useState<string | null>(null);
  const [showManualUpload, setShowManualUpload] = useState(false);

  const [saves, setSaves] = useState<SaveSlotRecord[]>([]);
  const [backups, setBackups] = useState<SaveSlotBackupRecord[]>([]);
  const [syncingSlotId, setSyncingSlotId] = useState<string | null>(null);
  const [syncingAllSaves, setSyncingAllSaves] = useState(false);
  const [saveGroupsOpen, setSaveGroupsOpen] = useState<{
    states: boolean;
    sram: boolean;
    auto: boolean;
  }>({
    states: true,
    sram: true,
    auto: false,
  });
  const [slotLabelInput, setSlotLabelInput] = useState('');
  const [cheats, setCheats] = useState<CloudCheatRecord[]>([]);
  const [newCheatName, setNewCheatName] = useState('');
  const [newCheatFormat, setNewCheatFormat] = useState<CheatFormat>(sys.defaultCheatFormat);
  const [newCheatCode, setNewCheatCode] = useState('');
  const [cheatError, setCheatError] = useState<string | null>(null);
  const [submittingCheat, setSubmittingCheat] = useState(false);

  const [engineError, setEngineError] = useState<string | null>(null);
  const [bootMessage, setBootMessage] = useState<string>('Booting alawiEMU runtime...');
  const [bootNonce, setBootNonce] = useState(0);

  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const viewportAreaRef = useRef<HTMLDivElement | null>(null);
  const demoCanvasSlotRef = useRef<HTMLDivElement | null>(null);
  const libretroHostRef = useRef<HTMLDivElement | null>(null);
  const saveFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastSessionFlushRef = useRef<number>(Date.now());
  const lastSramChecksumRef = useRef<string | null>(null);
  const romRef = useRef(rom);
  romRef.current = rom;

  const onRomCachedRef = useRef(onRomCached);
  onRomCachedRef.current = onRomCached;
  const onSavesUpdatedRef = useRef(onSavesUpdated);
  onSavesUpdatedRef.current = onSavesUpdated;
  const onAchievementsUnlockedRef = useRef(onAchievementsUnlocked);
  onAchievementsUnlockedRef.current = onAchievementsUnlocked;
  const onGamepadDetectedRef = useRef(onGamepadDetected);
  onGamepadDetectedRef.current = onGamepadDetected;
  const onCheatsCountChangeRef = useRef(onCheatsCountChange);
  onCheatsCountChangeRef.current = onCheatsCountChange;

  const isTouchDevice = useDeviceTouchDetection();
  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);
  const touchState = useTouchLayoutState(flashStatus);

  const biosStatus = useMemo(
    () => getBiosStatusForSystem(rom.systemId, storedBios),
    [rom.systemId, storedBios]
  );

  const activeCheatCount = useMemo(() => cheats.filter((c) => c.enabled).length, [cheats]);

  const latestLoadableState = useMemo(
    () =>
      saves.find(
        (s) => (s.saveType === 'state' || s.saveType === 'autosave') && Boolean(s.payloadBase64)
      ) ?? null,
    [saves]
  );

  const cloudQuotaBytesUsed = useMemo(
    () =>
      roms
        .filter((r) => r.cloudSyncStatus === 'synced' || r.cloudSyncStatus === 'cloud-only')
        .reduce((sum, r) => sum + (r.fileSizeBytes || 0), 0),
    [roms]
  );

  const refreshVault = useCallback(async () => {
    setLoadingSaves(true);
    try {
      const [loadedSaves, loadedBackups, loadedCheats] = await Promise.all([
        listSaves(rom.romHash),
        listLocalSaveBackups(rom.romHash),
        listCheatsForRom(rom.romHash),
      ]);
      setSaves(loadedSaves);
      setBackups(loadedBackups);
      setCheats(loadedCheats);
    } finally {
      setLoadingSaves(false);
    }
  }, [rom.romHash]);

  useEffect(() => {
    void refreshVault();
  }, [refreshVault, currentUser?.id]);

  const handleQuickSaveRef = useRef<(useCustomName?: boolean) => void>(() => {});
  const handleLoadSlotRef = useRef<(slot: SaveSlotRecord) => void>(() => {});

  const inputs = usePlayerInputs(
    engine,
    (sys.alawiCoreSystemId ?? null) as AlawiSystemId | null,
    {
      onToggleMenu: () => setMobileDrawerOpen((v) => !v),
      onQuickSave: () => handleQuickSaveRef.current(false),
      onQuickLoad: () => {
        if (latestLoadableState) handleLoadSlotRef.current(latestLoadableState);
      },
      menuOpen: mobileDrawerOpen || toolsModal !== null,
    }
  );

  const gamepadNotifiedRef = useRef(false);
  useEffect(() => {
    if (inputs.gamepadConnected && !gamepadNotifiedRef.current) {
      gamepadNotifiedRef.current = true;
      onGamepadDetectedRef.current();
    }
  }, [inputs.gamepadConnected]);

  useEffect(() => {
    if (activeCheatCount > 0) {
      onCheatsCountChangeRef.current(activeCheatCount);
    }
  }, [activeCheatCount]);

  // Orientation & ResizeObserver
  useEffect(() => {
    const onResize = () => setIsPortrait(window.innerHeight > window.innerWidth);
    window.addEventListener('resize', onResize);
    const el = viewportAreaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return () => window.removeEventListener('resize', onResize);
    }
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setViewportBox({ width: Math.floor(width), height: Math.floor(height) });
      engine.resizeViewport(Math.floor(width), Math.floor(height));
    });
    ro.observe(el);
    return () => {
      window.removeEventListener('resize', onResize);
      ro.disconnect();
    };
  }, [engine]);

  // Auto-hide mobile floating HUD in landscape
  useEffect(() => {
    if (isPortrait || mobileDrawerOpen || !coreReady) {
      setMobileHudVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setMobileHudVisible(false), 3500);
    return () => window.clearTimeout(timer);
  }, [isPortrait, mobileDrawerOpen, coreReady, mobileHudVisible]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement ?? doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Boot Theatre chime
  useEffect(() => {
    setBootTheatreVisible(true);
    playCartridgeBootSound();
    const timer = window.setTimeout(() => setBootTheatreVisible(false), 750);
    return () => window.clearTimeout(timer);
  }, [rom.id]);

  // Idle check for Rex PIP
  useEffect(() => {
    const bump = () => {
      lastActivityRef.current = Date.now();
      setRexPipMood((prev) => (prev === 'sleeping' ? 'playing' : prev));
    };
    window.addEventListener('keydown', bump, { passive: true });
    window.addEventListener('pointerdown', bump, { passive: true });
    const idleCheck = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current > 10 * 60 * 1000) {
        setRexPipMood('sleeping');
        setRexPipNote('Standing by.');
      }
    }, 30000);
    return () => {
      window.removeEventListener('keydown', bump);
      window.removeEventListener('pointerdown', bump);
      window.clearInterval(idleCheck);
    };
  }, []);

  const emitSramIfChanged = useCallback(
    async (bytes: Uint8Array, forceEmit: boolean, reason: string) => {
      if (!bytes.length || !hasMeaningfulBytes(bytes)) return false;
      const sum = fastChecksum(bytes);
      if (!forceEmit && sum === lastSramChecksumRef.current) return false;
      lastSramChecksumRef.current = sum;
      try {
        const saved = await commitSaveSlot({
          rom: romRef.current,
          slotNumber: 0,
          slotLabel: 'In-Game Save',
          saveType: 'sram',
          payloadBase64: uint8ArrayToBase64(bytes),
          byteSize: bytes.byteLength,
          skipIfUnchanged: true,
        });
        setLastAutoSyncAt(
          new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        );
        await refreshVault();
        onSavesUpdatedRef.current();
        if (reason === 'in-game') {
          flashStatus(
            saved.syncStatus === 'synced'
              ? 'In-game save synced to Cloud Save Vault.'
              : 'In-game save stored locally.'
          );
        }
        return true;
      } catch {
        return false;
      }
    },
    [flashStatus, refreshVault]
  );

  // Sync live shader, performance preset, watermark, volume, and cheats without rebooting ROM
  useEffect(() => {
    engine.setShader(mapShaderToAlawi(shader));
  }, [engine, shader]);

  useEffect(() => {
    engine.setPerformanceMode(mapPresetToAlawiMode(performancePreset));
  }, [engine, performancePreset]);

  useEffect(() => {
    engine.setWatermarkMode(watermarkMode);
  }, [engine, watermarkMode]);

  useEffect(() => {
    if (!coreReady) return;
    engine.applyCheats(
      cheats.map((c) => ({
        id: c.id,
        code: c.codeValue,
        description: c.name,
        enabled: c.enabled,
        createdAt: c.createdAt,
      }))
    );
  }, [engine, cheats, coreReady]);

  // Boot cartridge on AlawiEMUx engine (serialized teardown prevents cloud ROM boot loops)
  const normalizedRomHash = rom.romHash.toLowerCase();
  useEffect(() => {
    if (!sys.alawiCoreSystemId) {
      setCoreReady(false);
      return;
    }

    const mySeq = ++bootSeqRef.current;
    let cancelled = false;
    const isStale = () => cancelled || bootSeqRef.current !== mySeq;

    setCoreReady(false);
    setEngineError(null);
    setIsPaused(false);
    setFastForwardSpeed(1);
    setChunkProgress(null);
    checkpointAppliedRef.current = false;
    setAutoSaveMode(getPerGameAutoSave(normalizedRomHash));
    const currentRom = romRef.current;

    setBootMessage(
      currentRom.cloudSyncStatus === 'cloud-only'
        ? 'Downloading ROM chunks from Cloud Vault...'
        : 'Mounting cartridge on alawiEMU runtime...'
    );

    const unsubError = engine.on('error', (err: EngineError) => {
      if (!isStale()) {
        setEngineError(err.detail ? `${err.message} (${err.detail})` : err.message);
      }
    });
    const unsubState = engine.on('stateChange', ({ state }) => {
      if (!isStale()) {
        setIsPaused(state === 'paused');
      }
    });

    (async () => {
      try {
        // Wait for any previous engine.destroy() to finish so it never wipes our new mount
        await destroyChainRef.current.catch(() => {});
        if (isStale()) return;

        const [romResultRaw, existingSaves] = await Promise.all([
          getRomFileOrBinaryWithCloudFallback(currentRom, (prog) => {
            if (!isStale()) {
              setChunkProgress(prog);
              setBootMessage(
                `Downloading chunk ${prog.completedChunks} of ${prog.totalChunks} (${prog.percent}%)...`
              );
            }
          }),
          listSaves(currentRom.romHash).catch(() => [] as SaveSlotRecord[]),
        ]);
        if (isStale()) return;

        let romFile = romResultRaw.file;
        let romBuffer = romResultRaw.buffer;
        const downloadedFromCloud = romResultRaw.downloadedFromCloud;
        const romError = romResultRaw.error;

        setChunkProgress(null);
        setSaves(existingSaves);

        if (!romFile && !romBuffer) {
          setEngineError(
            romError ||
              'ROM binary not found locally or in your Cloud Vault. Re-import this cartridge.'
          );
          return;
        }

        const latestSram =
          existingSaves.find((s) => s.saveType === 'sram' && Boolean(s.payloadBase64)) ?? null;
        const initialSramBytes = latestSram?.payloadBase64
          ? base64ToUint8Array(latestSram.payloadBase64)
          : null;
        lastSramChecksumRef.current = initialSramBytes ? fastChecksum(initialSramBytes) : null;

        let mountCanvas: HTMLCanvasElement;
        if (demoCanvasSlotRef.current) {
          demoCanvasSlotRef.current.replaceChildren();
          mountCanvas = document.createElement('canvas');
          mountCanvas.width = 320;
          mountCanvas.height = 240;
          demoCanvasSlotRef.current.appendChild(mountCanvas);
        } else {
          mountCanvas = document.createElement('canvas');
        }

        await engine.mount(mountCanvas, libretroHostRef.current);
        if (isStale()) return;

        // Auto-mount all user-uploaded BIOS/firmware files before booting the cartridge
        const mountedBios = await mountAllStoredBios(engine);
        if (!isStale()) setStoredBios(mountedBios);

        const targetSystemId = (sys.alawiCoreSystemId ?? undefined) as AlawiSystemId | undefined;
        const loadInput = romFile
          ? {
              kind: 'file' as const,
              file: new File([romFile], currentRom.filename, {
                type: 'application/octet-stream',
              }),
            }
          : {
              kind: 'bytes' as const,
              bytes: new Uint8Array(romBuffer!),
              fileName: currentRom.filename,
            };
        // Release local buffer references promptly so GC can free RAM on iOS Safari
        romFile = null;
        romBuffer = null;

        const mountedFingerprint = await engine.loadCartridge(loadInput, {
          initialSram: initialSramBytes,
          ...(targetSystemId
            ? { systemIdOverride: targetSystemId, fallbackSystemId: targetSystemId }
            : {}),
        });
        if (isStale()) return;

        touchState.loadForSystem(mountedFingerprint.systemId);
        // Never silently overwrite the user's chosen systemId when they already selected one
        if (!targetSystemId) {
          const mappedAppSysId = (
            mountedFingerprint.systemId === 'ps1'
              ? 'psx'
              : mountedFingerprint.systemId === 'genesis'
                ? 'md'
                : mountedFingerprint.systemId
          ) as SystemId;
          if (mappedAppSysId in CONSOLE_SYSTEMS && mappedAppSysId !== currentRom.systemId) {
            void updateRomSystemId(currentRom.id, mappedAppSysId);
          }
        }

        setCoreReady(true);

        // Notify parent AFTER boot completes so library refresh never interrupts mounting
        if (downloadedFromCloud) {
          flashStatus('Cached cartridge locally in OPFS for instant future launches.');
          onRomCachedRef.current?.();
        } else if (initialSramBytes) {
          flashStatus('In-game save restored automatically from Cloud Save Vault.');
        }

        if (initialCheckpointBase64 && !checkpointAppliedRef.current) {
          checkpointAppliedRef.current = true;
          window.setTimeout(() => {
            void engine
              .loadStateBytes(base64ToUint8Array(initialCheckpointBase64))
              .then(() => flashStatus('Loaded Community Checkpoint.'))
              .catch(() => {});
          }, 500);
        }
      } catch (err) {
        if (!isStale()) {
          setChunkProgress(null);
          setEngineError(
            err instanceof Error ? err.message : 'Failed to start alawiEMU console runtime.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      unsubError();
      unsubState();
      destroyChainRef.current = destroyChainRef.current
        .then(() => engine.destroy())
        .catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rom.id, normalizedRomHash, sys.alawiCoreSystemId, bootNonce]);

  // Rolling 10-15 min auto-save state (deletes previous auto-save so only the closest state stays)
  useEffect(() => {
    if (!coreReady || isPaused) return;
    const prefs = loadAutoSavePrefs();
    const enabled = resolveAutoSaveEnabled({ ...prefs, perGame: { ...prefs.perGame, [normalizedRomHash]: autoSaveMode } }, normalizedRomHash);
    if (!enabled) return;

    const intervalMs = prefs.intervalMinutes * 60 * 1000;
    const timer = window.setInterval(async () => {
      try {
        const slotRecord = await engine.saveState(0, 'Auto-Save');
        if (!slotRecord.payload.byteLength) return;
        const { record } = await commitSaveSlotWithStatus({
          rom: romRef.current,
          slotNumber: 0,
          slotLabel: 'Auto-Save',
          saveType: 'autosave',
          payloadBase64: uint8ArrayToBase64(slotRecord.payload),
          byteSize: slotRecord.byteLength,
          thumbnailDataUrl: slotRecord.thumbnailDataUrl,
        });
        await pruneExtraAutoSaves(romRef.current.romHash, record.id);
        setLastAutoSyncAt(
          new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        );
        await refreshVault();
        onSavesUpdatedRef.current();
        flashStatus(`Auto-saved progress (${prefs.intervalMinutes}m rolling slot).`);
      } catch {
        // Ignore cores that do not support save states mid-frame
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [coreReady, isPaused, autoSaveMode, normalizedRomHash, engine, refreshVault, flashStatus]);

  // Automatic SRAM polling + exit flush
  useEffect(() => {
    if (!coreReady) return;
    const poll = window.setInterval(() => {
      void engine
        .exportSram()
        .then((bytes) => emitSramIfChanged(bytes, false, 'in-game'))
        .catch(() => {});
    }, 30000);

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void engine
          .exportSram()
          .then((bytes) => emitSramIfChanged(bytes, false, 'background'))
          .catch(() => {});
      }
    };
    const onPageHide = () => {
      void engine
        .exportSram()
        .then((bytes) => emitSramIfChanged(bytes, false, 'exit'))
        .catch(() => {});
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [coreReady, engine, emitSramIfChanged]);

  // Live playtime tracking (30s batches so stage never re-renders on a 1s tick)
  useEffect(() => {
    const deviceLabel = detectDeviceLabel();
    const localHour = new Date().getHours();
    let mounted = true;
    const currentRom = romRef.current;
    const startTs = Date.now();
    setSessionStartMs(startTs);
    lastSessionFlushRef.current = startTs;

    postGameSession({
      romHash: currentRom.romHash,
      romTitle: currentRom.title,
      systemId: currentRom.systemId,
      durationSeconds: 0,
      deviceLabel,
      localHour,
      isStart: true,
    })
      .then((res) => {
        if (mounted && res.newlyUnlocked.length > 0) {
          onAchievementsUnlockedRef.current(res.newlyUnlocked);
        }
      })
      .catch(() => {});

    const tick = window.setInterval(() => {
      const now = Date.now();
      const chunk = Math.max(1, Math.round((now - lastSessionFlushRef.current) / 1000));
      lastSessionFlushRef.current = now;
      void touchRomLastPlayed(romRef.current, chunk).catch(() => {});
      postGameSession({
        romHash: romRef.current.romHash,
        romTitle: romRef.current.title,
        systemId: romRef.current.systemId,
        durationSeconds: chunk,
        deviceLabel,
        localHour: new Date().getHours(),
      })
        .then((res) => {
          if (mounted && res.newlyUnlocked.length > 0) {
            onAchievementsUnlockedRef.current(res.newlyUnlocked);
          }
        })
        .catch(() => {});
    }, 30000);

    return () => {
      mounted = false;
      window.clearInterval(tick);
      const remaining = Math.max(0, Math.round((Date.now() - lastSessionFlushRef.current) / 1000));
      lastSessionFlushRef.current = Date.now();
      if (remaining > 0) {
        void touchRomLastPlayed(romRef.current, remaining).catch(() => {});
      }
      void postGameSession({
        romHash: romRef.current.romHash,
        romTitle: romRef.current.title,
        systemId: romRef.current.systemId,
        durationSeconds: remaining,
        deviceLabel,
        localHour: new Date().getHours(),
        isEnd: true,
      }).catch(() => {});
    };
  }, [rom.id, rom.romHash]);

  // RAM Freeze loop
  useEffect(() => {
    if (!coreReady || frozenRam.length === 0) return;
    const timer = window.setInterval(() => {
      const heap = engine.getSystemRam() ?? engine.getGuestHeap();
      if (!heap) return;
      for (const f of frozenRamRef.current) {
        if (f.addr >= 0 && f.addr + 1 < heap.length) {
          heap[f.addr] = f.value & 0xff;
          if (f.byteWidth === 2) {
            heap[f.addr + 1] = (f.value >>> 8) & 0xff;
          }
        }
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [coreReady, engine, frozenRam.length]);

  // Live Soul Link Party RAM polling + party-update/faint-alert broadcast
  useEffect(() => {
    if (!coreReady || !pokemonProfile.isPokemon || pokemonProfile.partyStructOffsets.length === 0) {
      setRamStatus(pokemonProfile.isPokemon ? 'waiting' : 'unsupported');
      return;
    }
    const timer = window.setInterval(() => {
      const heap = engine.getSystemRam() ?? engine.getGuestHeap();
      if (!heap) {
        setRamStatus('waiting');
        return;
      }
      const snapshot = readPokemonPartyFromHeap(
        heap,
        (sys.alawiCoreSystemId ?? 'gba') as AlawiSystemId,
        pokemonProfile.partyStructOffsets,
        pokemonProfile.partySlotStride || 100
      );
      if (snapshot.length === 0) {
        setRamStatus('waiting');
        return;
      }
      setRamStatus('reading');

      const mapped: LivePartyMon[] = snapshot.map((s) => ({
        speciesId: s.speciesId,
        level: s.level,
        hp: s.hp,
        maxHp: s.maxHp,
      }));

      // Check faint transitions and broadcast over Soul Link party session
      const prev = prevPartyRef.current;
      let changed = prev.length !== mapped.length;
      for (let i = 0; i < mapped.length; i += 1) {
        const curMon = mapped[i];
        const prevMon = prev[i];
        if (!curMon) continue;
        if (!prevMon || curMon.hp !== prevMon.hp || curMon.level !== prevMon.level) {
          changed = true;
        }
        if (prevMon && prevMon.hp > 0 && curMon.hp === 0) {
          void partySessionRef.current?.sendSoulLinkEvent('faint-alert', {
            pokemonName: `Slot ${i + 1}`,
            routeName: 'Active Party',
          });
        }
      }

      if (changed) {
        prevPartyRef.current = mapped;
        setLiveParty(mapped);
        void partySessionRef.current?.sendSoulLinkEvent('party-update', mapped);
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [coreReady, engine, pokemonProfile, sys.alawiCoreSystemId]);

  const commitStateToSlot = useCallback(
    async (slotNumber: number, label: string) => {
      if (!coreReady) {
        flashStatus('Wait for game boot to finish before saving.');
        return;
      }
      setSavingNow(true);
      try {
        const slotRecord = await engine.saveState(slotNumber, label);
        const { record: savedState, syncError } = await commitSaveSlotWithStatus({
          rom: romRef.current,
          slotNumber,
          slotLabel: label,
          saveType: 'state',
          payloadBase64: uint8ArrayToBase64(slotRecord.payload),
          byteSize: slotRecord.byteLength,
          thumbnailDataUrl: slotRecord.thumbnailDataUrl,
        });

        const sramBytes = await engine.exportSram().catch(() => new Uint8Array(0));
        if (sramBytes.byteLength > 0 && hasMeaningfulBytes(sramBytes)) {
          lastSramChecksumRef.current = fastChecksum(sramBytes);
          await commitSaveSlot({
            rom: romRef.current,
            slotNumber: 0,
            slotLabel: 'In-Game Save',
            saveType: 'sram',
            payloadBase64: uint8ArrayToBase64(sramBytes),
            byteSize: sramBytes.byteLength,
          });
        }

        setSlotLabelInput('');
        setJustSaved(true);
        window.setTimeout(() => setJustSaved(false), 2200);
        setLastAutoSyncAt(
          new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        );
        await refreshVault();
        onSavesUpdatedRef.current();
        flashStatus(
          savedState.syncStatus === 'synced'
            ? `Saved "${label}" to Cloud Save Vault.`
            : syncError
            ? `Saved "${label}" locally (${syncError})`
            : `Saved "${label}" locally.`
        );
      } catch {
        flashStatus('Could not capture save state yet.');
      } finally {
        setSavingNow(false);
      }
    },
    [coreReady, engine, flashStatus, refreshVault]
  );

  const handleQuickSave = useCallback(
    async (useCustomName = false) => {
      const customLabel = useCustomName ? slotLabelInput.trim() : '';
      let slotNumber = 1;
      if (customLabel) {
        const usedStateSlots = new Set(
          saves.filter((s) => s.saveType === 'state').map((s) => s.slotNumber)
        );
        for (let i = 2; i <= 9; i += 1) {
          if (!usedStateSlots.has(i)) {
            slotNumber = i;
            break;
          }
        }
      }
      const label = customLabel || (slotNumber === 1 ? 'Save Slot 1' : `Slot 0${slotNumber}`);
      await commitStateToSlot(slotNumber, label);
    },
    [commitStateToSlot, saves, slotLabelInput]
  );

  const handleSaveNewSlot = useCallback(async () => {
    const usedStateSlots = new Set(
      saves.filter((s) => s.saveType === 'state').map((s) => s.slotNumber)
    );
    let nextSlot = 2;
    for (let i = 2; i <= 9; i += 1) {
      if (!usedStateSlots.has(i)) {
        nextSlot = i;
        break;
      }
    }
    const label = slotLabelInput.trim() || `Slot 0${nextSlot}`;
    await commitStateToSlot(nextSlot, label);
  }, [commitStateToSlot, saves, slotLabelInput]);

  handleQuickSaveRef.current = (useCustomName = false) => {
    void handleQuickSave(useCustomName);
  };

  const handleManualSyncSram = useCallback(async () => {
    if (!coreReady) {
      flashStatus('Wait for game boot to finish first.');
      return;
    }
    setSavingNow(true);
    try {
      const sramNow = await engine.exportSram();
      if (sramNow.byteLength > 0 && hasMeaningfulBytes(sramNow)) {
        lastSramChecksumRef.current = fastChecksum(sramNow);
        const { record: saved, syncError } = await commitSaveSlotWithStatus({
          rom: romRef.current,
          slotNumber: 0,
          slotLabel: 'In-Game Save',
          saveType: 'sram',
          payloadBase64: uint8ArrayToBase64(sramNow),
          byteSize: sramNow.byteLength,
        });
        setJustSaved(true);
        window.setTimeout(() => setJustSaved(false), 2200);
        setLastAutoSyncAt(
          new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        );
        await refreshVault();
        onSavesUpdatedRef.current();
        flashStatus(
          saved.syncStatus === 'synced'
            ? `In-game save synced (${formatByteSize(saved.byteSize)}).`
            : syncError
            ? `In-game save stored locally (${syncError})`
            : `In-game save stored locally (${formatByteSize(saved.byteSize)}).`
        );
      } else {
        flashStatus('No in-game battery save written yet.');
      }
    } catch {
      flashStatus('Could not read in-game SRAM.');
    } finally {
      setSavingNow(false);
    }
  }, [coreReady, engine, flashStatus, refreshVault]);

  const handleLoadSlot = useCallback(
    async (slot: SaveSlotRecord) => {
      if (!coreReady) {
        flashStatus('Wait for game boot to finish first.');
        return;
      }

      setLoadingSlotId(slot.id);
      const label =
        slot.slotLabel ||
        (slot.saveType === 'sram'
          ? 'In-Game Save'
          : slot.saveType === 'autosave'
          ? 'Auto-Save'
          : `Slot 0${slot.slotNumber}`);

      try {
        let payloadBase64 = slot.payloadBase64;
        if (!payloadBase64) {
          flashStatus(`Fetching "${label}" from Cloud Vault...`);
          const hydrated = await hydrateSavePayload(slot);
          if (!hydrated) {
            flashStatus('Save bytes are unavailable in Cloud Vault or this device.');
            return;
          }
          payloadBase64 = hydrated;
          setSaves((prev) =>
            prev.map((s) => (s.id === slot.id ? { ...s, payloadBase64: hydrated } : s))
          );
        }

        const now = Date.now();
        quickLoadTimestampsRef.current = [
          ...quickLoadTimestampsRef.current.filter((t) => now - t < 120_000),
          now,
        ];
        if (quickLoadTimestampsRef.current.length >= 5) {
          setRexPipMood('sweating');
          setRexPipNote('Rapid reloads');
          window.setTimeout(() => {
            setRexPipMood('playing');
            setRexPipNote(null);
          }, 6000);
        }

        const bytes = base64ToUint8Array(payloadBase64);
        if (slot.saveType === 'sram') {
          await putLocalSaveSlot({
            ...slot,
            payloadBase64,
            updatedAt: new Date().toISOString(),
          });
          const injectedLive = await engine.importSram(bytes);
          if (!injectedLive) {
            setBootNonce((n) => n + 1);
            flashStatus(`Rebooting cartridge with "${label}"...`);
            return;
          }
        } else {
          await engine.loadStateBytes(bytes);
        }
        flashStatus(`Loaded "${label}".`);
      } catch {
        flashStatus('Could not load save slot.');
      } finally {
        setLoadingSlotId(null);
      }
    },
    [coreReady, engine, flashStatus]
  );

  handleLoadSlotRef.current = (slot: SaveSlotRecord) => {
    void handleLoadSlot(slot);
  };

  const handleSyncSlotToCloud = useCallback(
    async (slot: SaveSlotRecord) => {
      setSyncingSlotId(slot.id);
      try {
        const res = await syncSaveSlotToCloud(slot);
        await refreshVault();
        onSavesUpdatedRef.current();
        if (res.ok) {
          setLastAutoSyncAt(
            new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
          );
          flashStatus(`Synced "${slot.slotLabel || `Slot 0${slot.slotNumber}`}" to Cloud Vault.`);
        } else {
          flashStatus(res.error || 'Could not sync save to Cloud Vault.');
        }
      } finally {
        setSyncingSlotId(null);
      }
    },
    [flashStatus, refreshVault]
  );

  const handleSyncAllLocalSaves = useCallback(async () => {
    const unsynced = saves.filter((s) => s.syncStatus !== 'synced');
    if (unsynced.length === 0) {
      await refreshVault();
      flashStatus('All saves are synced with Cloud Vault.');
      return;
    }
    setSyncingAllSaves(true);
    let syncedCount = 0;
    let firstErr: string | undefined;
    try {
      for (const s of unsynced) {
        const res = await syncSaveSlotToCloud(s);
        if (res.ok) syncedCount += 1;
        else if (!firstErr && res.error) firstErr = res.error;
      }
      await refreshVault();
      onSavesUpdatedRef.current();
      if (syncedCount > 0) {
        setLastAutoSyncAt(
          new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        );
      }
      flashStatus(
        syncedCount === unsynced.length
          ? `Synced ${syncedCount} save${syncedCount === 1 ? '' : 's'} to Cloud Vault.`
          : firstErr || `Synced ${syncedCount} of ${unsynced.length} saves.`
      );
    } finally {
      setSyncingAllSaves(false);
    }
  }, [flashStatus, refreshVault, saves]);

  const handleRestoreBackup = useCallback(
    async (bak: SaveSlotBackupRecord) => {
      if (!bak.payloadBase64) {
        flashStatus('Backup bytes unavailable.');
        return;
      }
      const restored: SaveSlotRecord = {
        id: bak.slotId,
        romHash: bak.romHash,
        romTitle: bak.romTitle,
        systemId: bak.systemId,
        slotNumber: bak.slotNumber,
        slotLabel: bak.slotLabel,
        saveType: bak.saveType,
        payloadBase64: bak.payloadBase64,
        byteSize: bak.byteSize,
        checksum: bak.checksum,
        deviceLabel: detectDeviceLabel(),
        updatedAt: new Date().toISOString(),
        syncStatus: 'local',
      };
      await putLocalSaveSlot(restored);
      await refreshVault();
      onSavesUpdatedRef.current();
      if (coreReady) {
        await handleLoadSlot(restored);
      } else {
        flashStatus(`Restored "${bak.slotLabel}" to active slot.`);
      }
    },
    [coreReady, flashStatus, handleLoadSlot, refreshVault]
  );

  const handleShareCheckpoint = async (slot: SaveSlotRecord) => {
    let payloadBase64 = slot.payloadBase64;
    if (!payloadBase64) {
      payloadBase64 = (await hydrateSavePayload(slot)) || '';
    }
    if (!payloadBase64) {
      flashStatus('Save payload unavailable to share.');
      return;
    }
    const sbUser = await getCurrentSupabaseUser();
    if (!currentUser || !sbUser) {
      flashStatus('Sign in to publish Jump-In Checkpoints.');
      return;
    }
    setSharingSlotId(slot.id);
    try {
      const label = slot.slotLabel || `Slot 0${slot.slotNumber}`;
      const res = await publishSupabaseActivityPost(sbUser, {
        username: currentUser.username,
        displayName: currentUser.displayName,
        postType: 'checkpoint',
        title: `${rom.title} - ${label}`,
        body: `Jump-In Save State (${formatByteSize(slot.byteSize)}).`,
        romHash: rom.romHash,
        systemId: rom.systemId,
        payload: {
          savePayloadBase64: payloadBase64,
          byteSize: slot.byteSize,
          slotLabel: label,
        },
      });
      if (res.ok) {
        flashStatus(`Shared "${label}" checkpoint.`);
        onCheckpointShared?.();
      } else {
        flashStatus(res.error || 'Could not publish checkpoint.');
      }
    } finally {
      setSharingSlotId(null);
    }
  };

  const handleRunRamScan = (params: {
    mode: 'exact' | 'increased' | 'decreased';
    value: number;
    byteWidth: 1 | 2;
    reset: boolean;
  }) => {
    setRamScanning(true);
    try {
      const heap = engine.getGuestHeap();
      if (!heap || !heap.length) {
        setRamCandidates([]);
        setRamTotalMatches(0);
        setRamHeapLength(0);
        flashStatus('Guest RAM heap unavailable for this core.');
        return;
      }
      const width = params.byteWidth;
      const targetVal = Number(params.value) || 0;
      const readAt = (addr: number) =>
        width === 2 ? (heap[addr] ?? 0) | ((heap[addr + 1] ?? 0) << 8) : (heap[addr] ?? 0);
      const matches: RamCandidate[] = [];
      let total = 0;

      if (ramCandidates.length > 0 && !params.reset) {
        for (const item of ramCandidates) {
          if (item.addr < 0 || item.addr + width > heap.length) continue;
          const curV = readAt(item.addr);
          let ok = false;
          if (params.mode === 'exact') ok = curV === targetVal;
          else if (params.mode === 'decreased')
            ok = targetVal > 0 ? item.value - curV === targetVal : curV < item.value;
          else if (params.mode === 'increased')
            ok = targetVal > 0 ? curV - item.value === targetVal : curV > item.value;
          if (ok) {
            total += 1;
            if (matches.length < 4000) matches.push({ addr: item.addr, value: curV });
          }
        }
      } else {
        const scanLimit = Math.min(heap.length - width, 2 * 1024 * 1024);
        for (let a = 0; a < scanLimit; a += width) {
          const v = readAt(a);
          if (v === targetVal) {
            total += 1;
            if (matches.length < 4000) matches.push({ addr: a, value: v });
          }
        }
      }

      setRamCandidates(matches);
      setRamTotalMatches(total);
      setRamHeapLength(heap.length);
      onRamScanPerformed?.();
    } finally {
      setRamScanning(false);
    }
  };

  const handleWriteRam = (addr: number, value: number, byteWidth: 1 | 2) => {
    const heap = engine.getGuestHeap();
    if (heap && addr >= 0 && addr + 1 < heap.length) {
      heap[addr] = value & 0xff;
      if (byteWidth === 2) heap[addr + 1] = (value >>> 8) & 0xff;
      setRamCandidates((prev) => prev.map((c) => (c.addr === addr ? { ...c, value } : c)));
      flashStatus(`Wrote ${value} to 0x${addr.toString(16).toUpperCase()}.`);
      onRamScanPerformed?.();
    }
  };

  const handleToggleFreezeRam = (addr: number, value: number, byteWidth: 1 | 2) => {
    setFrozenRam((prev) => {
      const exists = prev.some((f) => f.addr === addr);
      return exists ? prev.filter((f) => f.addr !== addr) : [...prev, { addr, value, byteWidth }];
    });
    onRamScanPerformed?.();
  };

  const handlePublishRamCode = async (params: {
    name: string;
    codeValue: string;
    addrHex: string;
  }) => {
    const record: CloudCheatRecord = {
      id: generateUuid(),
      romHash: rom.romHash,
      systemId: rom.systemId,
      name: params.name,
      codeFormat: sys.defaultCheatFormat,
      codeValue: params.codeValue,
      enabled: true,
      createdAt: new Date().toISOString(),
      syncStatus: 'local',
    };
    await saveCheatRecord(record);
    await refreshVault();

    const sbUser = await getCurrentSupabaseUser();
    if (currentUser && sbUser) {
      await publishSupabaseActivityPost(sbUser, {
        username: currentUser.username,
        displayName: currentUser.displayName,
        postType: 'cheat_code',
        title: `${rom.title}: ${params.name}`,
        body: `Verified via RAM X-Ray at ${params.addrHex}.`,
        romHash: rom.romHash,
        systemId: rom.systemId,
        payload: {
          name: params.name,
          codeFormat: sys.defaultCheatFormat,
          codeValue: params.codeValue,
        },
      });
    }
    onCommunityCheatPublished?.();
    flashStatus(`Published "${params.name}".`);
  };

  const handleCaptureHostCanvasStream = (): MediaStream | null => {
    try {
      const canvas = engine.getActiveCanvas();
      if (canvas && typeof canvas.captureStream === 'function') {
        return canvas.captureStream(60);
      }
    } catch {
      // Ignore capture error
    }
    return null;
  };

  const handleCrowdModifier = (kind: CrowdModifierType, senderName: string) => {
    if (!allowCrowdInterference) return;
    setActiveCrowdEffect(kind);
    const label =
      kind === 'flip-screen'
        ? 'Flipped Screen (10s)'
        : kind === 'dmg-green'
        ? 'DMG Filter (12s)'
        : 'Confetti';
    flashStatus(`${senderName} triggered ${label}`);
    window.setTimeout(() => {
      setActiveCrowdEffect((cur) => (cur === kind ? null : cur));
    }, kind === 'dmg-green' ? 12000 : kind === 'flip-screen' ? 10000 : 4000);
  };

  const handleExitWithAutoSave = useCallback(
    async (destination?: string) => {
      if (!coreReady || exitingWithSave) {
        if (destination && onNavigate) onNavigate(destination);
        else onBack();
        return;
      }
      setExitingWithSave(true);
      try {
        await Promise.race([
          (async () => {
            const sramBytes = await engine.exportSram().catch(() => new Uint8Array(0));
            if (sramBytes.byteLength > 0 && hasMeaningfulBytes(sramBytes)) {
              await commitSaveSlot({
                rom: romRef.current,
                slotNumber: 0,
                slotLabel: 'In-Game Save',
                saveType: 'sram',
                payloadBase64: uint8ArrayToBase64(sramBytes),
                byteSize: sramBytes.byteLength,
              });
            }
            const autoState = await engine.saveState(0, 'Auto-Save Checkpoint').catch(() => null);
            if (autoState && autoState.byteLength > 0) {
              await commitSaveSlot({
                rom: romRef.current,
                slotNumber: 0,
                slotLabel: 'Auto-Save Checkpoint',
                saveType: 'autosave',
                payloadBase64: uint8ArrayToBase64(autoState.payload),
                byteSize: autoState.byteLength,
                thumbnailDataUrl: autoState.thumbnailDataUrl,
              });
            }
            onSavesUpdatedRef.current();
          })(),
          new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
        ]);
      } finally {
        setExitingWithSave(false);
        if (destination && onNavigate) onNavigate(destination);
        else onBack();
      }
    },
    [coreReady, engine, exitingWithSave, onBack, onNavigate]
  );

  const handleImportSaveFile = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const base64 = uint8ArrayToBase64(bytes);
    const isSram = /\.(sav|srm|dsv|eep|fla|sra)$/i.test(file.name);
    const saveType = isSram ? 'sram' : 'state';
    const slotNumber = isSram
      ? 0
      : Math.min(9, saves.filter((s) => s.saveType === 'state').length + 1);

    const saved = await commitSaveSlot({
      rom,
      slotNumber,
      slotLabel:
        slotLabelInput.trim() || (isSram ? 'Imported In-Game Save' : file.name.replace(/\.[^.]+$/, '')),
      saveType,
      payloadBase64: base64,
      byteSize: bytes.byteLength,
    });

    setSlotLabelInput('');
    await refreshVault();
    onSavesUpdated();

    if (isSram && coreReady) {
      const injectedLive = await engine.importSram(bytes);
      if (!injectedLive) {
        setBootNonce((n) => n + 1);
        flashStatus(`Rebooting cartridge with "${saved.slotLabel || file.name}"...`);
      } else {
        flashStatus(`Imported "${saved.slotLabel || file.name}" into active cartridge.`);
      }
    } else {
      flashStatus(`Imported "${saved.slotLabel || file.name}".`);
    }
  };

  const handleDeleteSlot = async (slot: SaveSlotRecord) => {
    await deleteSaveSlot(slot);
    await refreshVault();
    onSavesUpdated();
    flashStatus(`Deleted "${slot.slotLabel || `Slot 0${slot.slotNumber}`}".`);
  };

  const handleExportSave = async (slot: SaveSlotRecord) => {
    let payloadBase64 = slot.payloadBase64;
    if (!payloadBase64) {
      payloadBase64 = (await hydrateSavePayload(slot)) || '';
    }
    if (!payloadBase64) {
      flashStatus('Could not download save payload from Cloud Vault.');
      return;
    }
    const bytes = base64ToUint8Array(payloadBase64);
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rom.filename.replace(/\.[^.]+$/, '')}_slot${slot.slotNumber}.${
      slot.saveType === 'sram' ? 'sav' : 'state'
    }`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleCheat = async (cheat: CloudCheatRecord) => {
    const updated: CloudCheatRecord = { ...cheat, enabled: !cheat.enabled };
    await saveCheatRecord(updated);
    await refreshVault();
    flashStatus(`${updated.name} ${updated.enabled ? 'enabled' : 'disabled'}.`);
  };

  const handleAddCheat = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheatError(null);
    const trimmedName = newCheatName.trim();
    if (!trimmedName) {
      setCheatError('Enter a name for this cheat.');
      return;
    }
    const clientCheck = validateCheatCode(newCheatFormat, newCheatCode);
    if (!clientCheck.valid) {
      setCheatError(clientCheck.error || 'Invalid cheat code format.');
      return;
    }
    setSubmittingCheat(true);
    try {
      const res = await fetch('/api/validate/cheat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          codeFormat: newCheatFormat,
          codeValue: newCheatCode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setCheatError(data.error || 'Server rejected cheat code.');
        return;
      }
      const record: CloudCheatRecord = {
        id: generateUuid(),
        romHash: rom.romHash,
        systemId: rom.systemId,
        name: data.sanitized.name,
        codeFormat: data.sanitized.codeFormat,
        codeValue: data.sanitized.codeValue,
        enabled: true,
        createdAt: new Date().toISOString(),
        syncStatus: 'local',
      };
      await saveCheatRecord(record);
      setNewCheatName('');
      setNewCheatCode('');
      await refreshVault();
      flashStatus(`Added "${record.name}".`);
    } catch {
      setCheatError('Could not validate cheat code.');
    } finally {
      setSubmittingCheat(false);
    }
  };

  const handleRemoveCheat = async (id: string) => {
    await removeCheatRecord(id);
    await refreshVault();
    flashStatus('Removed cheat entry.');
  };

  const handleTogglePlayPause = () => {
    if (!coreReady) return;
    if (isPaused) {
      engine.start();
      setIsPaused(false);
    } else {
      engine.pause();
      setIsPaused(true);
    }
  };

  const handleCycleFastForward = () => {
    if (!coreReady) return;
    const next: FastForwardSpeed = fastForwardSpeed === 1 ? 2 : fastForwardSpeed === 2 ? 3 : 1;
    setFastForwardSpeed(next);
    engine.setFastForwardSpeed(next);
    flashStatus(next === 1 ? 'Normal speed (1x)' : `Fast-forward ${next}x`);
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    engine.setMuted(next);
  };

  const handleVolumeChange = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    engine.setVolume(clamped);
    if (clamped > 0 && muted) {
      setMuted(false);
      engine.setMuted(false);
    }
  };

  const handleToggleFullscreen = async () => {
    const el = stageWrapperRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    }) | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void>;
    };
    try {
      const currentFs = document.fullscreenElement ?? doc.webkitFullscreenElement;
      if (currentFs) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        setPseudoFullscreen(false);
      } else if (el?.requestFullscreen) {
        await el.requestFullscreen();
        setPseudoFullscreen(false);
      } else if (el?.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
        setPseudoFullscreen(false);
      } else {
        setPseudoFullscreen((v) => !v);
      }
    } catch {
      setPseudoFullscreen((v) => !v);
    }
  };

  const stageBoxStyle = useMemo<React.CSSProperties>(() => {
    const padX = isTouchDevice ? (isPortrait ? 12 : 16) : 24;
    const padY = isTouchDevice ? (isPortrait ? 16 : 16) : showCanvasHud ? 84 : 24;
    const availW = Math.max(240, viewportBox.width - padX);
    // In mobile portrait, cap game viewport height to top 44% so it sits cleanly above the Delta-style deck
    const rawAvailH = Math.max(180, viewportBox.height - padY);
    const availH =
      isTouchDevice && isPortrait ? Math.min(rawAvailH, Math.floor(viewportBox.height * 0.44)) : rawAvailH;

    if (viewportBox.width === 0 || viewportBox.height === 0) {
      const ratio = parseAspectNumeric(aspectMode, sys.nativeWidth, sys.nativeHeight);
      return ratio === null
        ? { width: '100%', height: '100%' }
        : { width: '100%', height: '100%', maxHeight: '100%', aspectRatio: String(ratio) };
    }

    const targetRatio = parseAspectNumeric(aspectMode, sys.nativeWidth, sys.nativeHeight);
    if (targetRatio === null) {
      return { width: `${availW}px`, height: `${availH}px` };
    }

    let w = availW;
    let h = w / targetRatio;
    if (h > availH) {
      h = availH;
      w = h * targetRatio;
    }
    return {
      width: `${Math.floor(w)}px`,
      height: `${Math.floor(h)}px`,
    };
  }, [
    aspectMode,
    isPortrait,
    isTouchDevice,
    showCanvasHud,
    sys.nativeHeight,
    sys.nativeWidth,
    viewportBox.height,
    viewportBox.width,
  ]);

  const activeTouchOpacity = touchState.touchLayout.zones.dpad.opacity;
  const activeTouchScale = touchState.touchLayout.zones.dpad.scale;
  const targetAlawiSystemId = (sys.alawiCoreSystemId ?? 'gba') as AlawiSystemId;
  const cloudQuotaPct = Math.min(
    100,
    Math.round((cloudQuotaBytesUsed / USER_CLOUD_ROM_QUOTA_BYTES) * 100)
  );

  const stateSaves = useMemo(
    () =>
      saves
        .filter((s) => s.saveType === 'state')
        .sort((a, b) => a.slotNumber - b.slotNumber || Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [saves]
  );
  const sramSaves = useMemo(
    () =>
      saves
        .filter((s) => s.saveType === 'sram')
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [saves]
  );
  const autoSaves = useMemo(
    () =>
      saves
        .filter((s) => s.saveType === 'autosave')
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [saves]
  );
  const unsyncedSaveCount = useMemo(
    () => saves.filter((s) => s.syncStatus !== 'synced').length,
    [saves]
  );

  const renderSaveRow = (slot: SaveSlotRecord, compact: boolean) => {
    const label =
      slot.slotLabel ||
      (slot.saveType === 'sram'
        ? 'In-Game Save'
        : slot.saveType === 'autosave'
        ? 'Auto-Save'
        : `Slot 0${slot.slotNumber}`);
    const isSynced = slot.syncStatus === 'synced';
    const isBusySync = syncingSlotId === slot.id;
    const isBusyLoad = loadingSlotId === slot.id;
    const isBusyShare = sharingSlotId === slot.id;

    return (
      <div
        key={slot.id}
        className="py-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] last:border-b-0"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {slot.thumbnailDataUrl && (
            <img
              src={slot.thumbnailDataUrl}
              alt={label}
              className="w-11 h-8 rounded object-cover border border-[var(--border-hairline)] shrink-0 bg-black"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              {slot.saveType === 'state' && (
                <span className="px-1.5 py-0.5 rounded bg-[#181A20] border border-[var(--border-hairline)] text-[9px] font-semibold text-[#F97316] shrink-0">
                  S{slot.slotNumber}
                </span>
              )}
              <span className="font-medium text-[#F4F4F5] truncate text-[12px]">{label}</span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-[#71717A] tabular-nums">
              <span>{formatByteSize(slot.byteSize)}</span>
              <span>·</span>
              <span>
                {new Date(slot.updatedAt).toLocaleTimeString([], {
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </span>
              <span>·</span>
              <span className={isSynced ? 'text-[#22C55E]' : 'text-[#F59E0B]'}>
                {isSynced ? 'Cloud' : 'Local'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!isSynced && (
            <button
              type="button"
              disabled={isBusySync}
              onClick={() => void handleSyncSlotToCloud(slot)}
              title="Push save to Cloud Vault"
              aria-label={`Sync ${label} to cloud`}
              className="px-1.5 py-1 rounded border border-[#F59E0B]/40 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 text-[#F59E0B] text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              {isBusySync ? (
                <Loader2 className="w-2.5 h-2.5 animate-spin" strokeWidth={1.5} />
              ) : (
                <CloudUpload className="w-2.5 h-2.5" strokeWidth={1.5} />
              )}
              {!compact && <span>Sync</span>}
            </button>
          )}
          <button
            type="button"
            disabled={!coreReady || isBusyLoad}
            onClick={() => void handleLoadSlot(slot)}
            className="px-2 py-1 rounded bg-[#22C55E] hover:bg-[#16A34A] text-[#08090B] text-[10px] font-semibold disabled:opacity-45 cursor-pointer tactile-press inline-flex items-center gap-1"
          >
            {isBusyLoad && <Loader2 className="w-2.5 h-2.5 animate-spin" strokeWidth={1.5} />}
            <span>Load</span>
          </button>
          <button
            type="button"
            disabled={isBusyShare}
            onClick={() => void handleShareCheckpoint(slot)}
            aria-label="Share checkpoint"
            title="Share Jump-In Checkpoint"
            className="p-1 text-[#A1A1AA] hover:text-[#F97316] disabled:opacity-45 cursor-pointer"
          >
            {isBusyShare ? (
              <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
            ) : (
              <Share2 className="w-3 h-3" strokeWidth={1.5} />
            )}
          </button>
          <button
            type="button"
            onClick={() => void handleExportSave(slot)}
            aria-label="Download save"
            title="Download save file"
            className="p-1 text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            <Download className="w-3 h-3" strokeWidth={1.5} />
          </button>
          {compact ? (
            <button
              type="button"
              onClick={() => void handleDeleteSlot(slot)}
              aria-label="Delete save"
              className="p-1 text-[#71717A] hover:text-[#EF4444] cursor-pointer"
            >
              <Trash2 className="w-3 h-3" strokeWidth={1.5} />
            </button>
          ) : (
            <HoldButton
              size="sm"
              holdTime={900}
              radius={8}
              backgroundColor="#181A20"
              fillColor="#EF4444"
              textColor="#A1A1AA"
              fillTextColor="#ffffff"
              doneLabel="Deleted"
              onHold={() => void handleDeleteSlot(slot)}
            >
              Del
            </HoldButton>
          )}
        </div>
      </div>
    );
  };

  const renderFoldableSavesManager = (compact = false) => (
    <div className="space-y-3 text-xs">
      {/* Cloud Sync Status Strip */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[#181A20] px-3 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                currentUser && unsyncedSaveCount === 0
                  ? 'bg-[#22C55E]'
                  : currentUser
                  ? 'bg-[#F59E0B]'
                  : 'bg-[#71717A]'
              }`}
            />
            <span className="font-semibold text-[#F4F4F5] truncate">
              {currentUser
                ? unsyncedSaveCount === 0
                  ? 'Cloud Synced'
                  : `${unsyncedSaveCount} Pending Sync`
                : 'Local Vault'}
            </span>
          </div>
          <div className="text-[10px] text-[#71717A] mt-0.5 truncate">
            {currentUser
              ? lastAutoSyncAt
                ? `Last sync ${lastAutoSyncAt} · ${saves.length} saves`
                : `${saves.length} save${saves.length === 1 ? '' : 's'} tracked`
              : 'Sign in to sync saves across devices'}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {currentUser ? (
            <button
              type="button"
              disabled={syncingAllSaves}
              onClick={() => void handleSyncAllLocalSaves()}
              className="px-2.5 py-1 rounded-md border border-[var(--border-hairline)] bg-[#101114] hover:border-[#22C55E] text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw
                className={`w-3 h-3 text-[#22C55E] ${syncingAllSaves ? 'animate-spin' : ''}`}
                strokeWidth={1.5}
              />
              <span>{unsyncedSaveCount > 0 ? 'Sync All' : 'Refresh'}</span>
            </button>
          ) : (
            onNavigate && (
              <button
                type="button"
                onClick={() => void handleExitWithAutoSave('/login')}
                className="px-2.5 py-1 rounded-md bg-[#F97316] text-[#08090B] text-[10px] font-semibold cursor-pointer"
              >
                Sign In
              </button>
            )
          )}
        </div>
      </div>

      {/* Quick Create & Import Controls */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={slotLabelInput}
            onChange={(e) => setSlotLabelInput(e.target.value)}
            placeholder="Label (optional, e.g. Boss)"
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#181A20] border border-[var(--border-hairline)] text-white text-[11px]"
          />
          <button
            type="button"
            disabled={!coreReady || savingNow}
            onClick={() => void handleQuickSave(true)}
            className="px-2.5 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] text-[11px] font-semibold disabled:opacity-45 cursor-pointer tactile-press shrink-0"
          >
            {savingNow ? 'Saving...' : 'Quick Save'}
          </button>
          <button
            type="button"
            disabled={!coreReady || savingNow}
            onClick={() => void handleSaveNewSlot()}
            title="Save to next open slot (S2-S9)"
            className="px-2 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[#181A20] hover:border-[#F97316] text-[#F4F4F5] text-[11px] font-semibold disabled:opacity-45 cursor-pointer inline-flex items-center gap-1 shrink-0"
          >
            <Plus className="w-3 h-3 text-[#F97316]" strokeWidth={1.5} />
            <span>Slot</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!coreReady || savingNow}
            onClick={() => void handleManualSyncSram()}
            className="flex-1 py-1.5 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[#181A20] hover:border-[#22C55E] text-[11px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <HardDrive className="w-3 h-3 text-[#22C55E]" strokeWidth={1.5} />
            <span>Sync SRAM</span>
          </button>
          <button
            type="button"
            onClick={() => saveFileInputRef.current?.click()}
            className="py-1.5 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[#181A20] hover:border-[#F97316] text-[11px] inline-flex items-center gap-1 cursor-pointer"
          >
            <Upload className="w-3 h-3" strokeWidth={1.5} />
            <span>Import .sav</span>
          </button>
        </div>
      </div>

      {/* Foldable Accordion Sections */}
      {loadingSaves ? (
        <div className="space-y-2 py-1">
          <div className="h-12 rounded-lg skeleton-shimmer" />
          <div className="h-12 rounded-lg skeleton-shimmer" />
        </div>
      ) : saves.length === 0 && backups.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--border-hairline)] px-3 py-5 text-center text-[11px] text-[#71717A] space-y-1">
          <p className="text-[#A1A1AA] font-medium">No saves for {rom.title} yet</p>
          <p>Hit Quick Save or + Slot anytime while playing to store states in your vault.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {/* 1. Save States */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[#14161C] overflow-hidden">
            <button
              type="button"
              onClick={() => setSaveGroupsOpen((p) => ({ ...p, states: !p.states }))}
              aria-expanded={saveGroupsOpen.states}
              className="w-full px-3 py-2 flex items-center justify-between text-left bg-[#181A20] hover:bg-[#1E2129] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold text-[11px] text-[#F4F4F5]">
                {saveGroupsOpen.states ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#F97316]" strokeWidth={1.5} />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                )}
                <span>Save States</span>
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#101114] text-[10px] text-[#A1A1AA] tabular-nums">
                {stateSaves.length}
              </span>
            </button>
            {saveGroupsOpen.states && (
              <div className="px-3 py-1">
                {stateSaves.length === 0 ? (
                  <p className="py-2.5 text-[11px] text-[#71717A]">
                    No manual state snapshots yet.
                  </p>
                ) : (
                  stateSaves.map((slot) => renderSaveRow(slot, compact))
                )}
              </div>
            )}
          </div>

          {/* 2. In-Game SRAM */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[#14161C] overflow-hidden">
            <button
              type="button"
              onClick={() => setSaveGroupsOpen((p) => ({ ...p, sram: !p.sram }))}
              aria-expanded={saveGroupsOpen.sram}
              className="w-full px-3 py-2 flex items-center justify-between text-left bg-[#181A20] hover:bg-[#1E2129] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold text-[11px] text-[#F4F4F5]">
                {saveGroupsOpen.sram ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#22C55E]" strokeWidth={1.5} />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                )}
                <span>In-Game Saves (SRAM)</span>
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#101114] text-[10px] text-[#A1A1AA] tabular-nums">
                {sramSaves.length}
              </span>
            </button>
            {saveGroupsOpen.sram && (
              <div className="px-3 py-1">
                {sramSaves.length === 0 ? (
                  <p className="py-2.5 text-[11px] text-[#71717A]">
                    Save inside the game menu or click Sync SRAM to capture battery memory.
                  </p>
                ) : (
                  sramSaves.map((slot) => renderSaveRow(slot, compact))
                )}
              </div>
            )}
          </div>

          {/* 3. Auto-Saves & Backups */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[#14161C] overflow-hidden">
            <button
              type="button"
              onClick={() => setSaveGroupsOpen((p) => ({ ...p, auto: !p.auto }))}
              aria-expanded={saveGroupsOpen.auto}
              className="w-full px-3 py-2 flex items-center justify-between text-left bg-[#181A20] hover:bg-[#1E2129] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold text-[11px] text-[#F4F4F5]">
                {saveGroupsOpen.auto ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#F97316]" strokeWidth={1.5} />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                )}
                <Clock className="w-3 h-3 text-[#71717A]" strokeWidth={1.5} />
                <span>Auto-Saves &amp; Backups</span>
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#101114] text-[10px] text-[#A1A1AA] tabular-nums">
                {autoSaves.length + backups.length}
              </span>
            </button>
            {saveGroupsOpen.auto && (
              <div className="px-3 py-1">
                {autoSaves.length === 0 && backups.length === 0 ? (
                  <p className="py-2.5 text-[11px] text-[#71717A]">
                    No auto-saves or overwritten slot backups archived yet.
                  </p>
                ) : (
                  <>
                    {autoSaves.map((slot) => renderSaveRow(slot, compact))}
                    {backups.map((bak) => (
                      <div
                        key={bak.id}
                        className="py-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] last:border-b-0"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] text-[#F4F4F5] truncate">
                            <History className="w-3 h-3 text-[#A1A1AA] shrink-0" strokeWidth={1.5} />
                            <span className="truncate">{bak.slotLabel}</span>
                          </div>
                          <div className="text-[10px] text-[#71717A] tabular-nums">
                            Backup · {formatByteSize(bak.byteSize)} ·{' '}
                            {new Date(bak.backedUpAt).toLocaleTimeString([], {
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRestoreBackup(bak)}
                          className="px-2 py-1 rounded border border-[var(--border-hairline)] bg-[#181A20] hover:border-[#22C55E] text-[#22C55E] text-[10px] font-semibold cursor-pointer shrink-0"
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  // Focused Right-Side Command Rail (Saves | Couch Play | Soul Link | Cloud ROMs) - Flat hairline layout
  const commandRailContent = (
    <div className="flex flex-col h-full bg-[#101114] text-[#F4F4F5]">
      <div className="px-4 py-3 border-b border-[var(--border-hairline)] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-sm font-bold tracking-tight">Command Rail</span>
          <div className="flex items-center gap-1.5">
            {activePartyCode && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#22C55E]/15 text-[#22C55E] text-[10px]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                {activePartyCode}
              </span>
            )}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              aria-label="Close command rail"
              className="md:hidden min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg hover:bg-[#22252E] text-[#A1A1AA] cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Command rail tabs"
          className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#181A20] border border-[var(--border-hairline)]"
        >
          {(
            [
              { id: 'saves', label: `Saves (${saves.length})` },
              { id: 'couch', label: activePartyCode ? `Couch (${partyMembers.length})` : 'Couch' },
              { id: 'soullink', label: 'Soul Link' },
              { id: 'cloud', label: 'Vault' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeRailTab === t.id}
              onClick={() => setActiveRailTab(t.id)}
              className={`py-1.5 px-1.5 min-h-[32px] rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap truncate cursor-pointer tactile-press ${
                activeRailTab === t.id
                  ? 'bg-[#F97316] text-[#08090B]'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-2">
        {activeRailTab === 'saves' && (
          <div className="py-1">{renderFoldableSavesManager(false)}</div>
        )}
        {activeRailTab === 'couch' && (
          <PartyCoopPanel
            romTitle={rom.title}
            romHash={rom.romHash}
            systemId={rom.systemId}
            currentUser={currentUser}
            companionConfig={companionConfig}
            initialPartyCode={initialPartyCode}
            allowCrowdInterference={allowCrowdInterference}
            onToggleCrowdInterference={setAllowCrowdInterference}
            onAttachHostCanvasStream={handleCaptureHostCanvasStream}
            onP2InputReceived={(keyIndex, pressed) => {
              engine.sendPortInput(2, keyIndex, pressed);
            }}
            onPortInputReceived={(port, keyIndex, pressed) => {
              engine.sendPortInput(port, keyIndex, pressed);
            }}
            onRemoteStreamsChange={(streams, members) => {
              setWatchedStreams(streams);
              setPartyMembers(members);
            }}
            onPartnerPartyReceived={(party) => setPartnerParty(party)}
            onCrowdModifierReceived={handleCrowdModifier}
            onSoulLinkFaintReceived={(monName, routeName, senderName) => {
              setFaintBanner(`${senderName} lost ${monName} on ${routeName}. Box linked partner.`);
              setActiveRailTab('soullink');
            }}
            onSoulLinkEncountersReceived={(encounters) => {
              setSyncedSoulLinkEncounters(encounters);
            }}
            onPartyConnected={(code, session) => {
              setActivePartyCode(code);
              partySessionRef.current = session;
              onPartySessionStarted?.();
            }}
            onPartyDisconnected={() => {
              setActivePartyCode('');
              setWatchedStreams(new Map());
              setPartyMembers([]);
              partySessionRef.current = null;
            }}
          />
        )}

        {activeRailTab === 'soullink' && (
          <SoulLinkPanel
            romTitle={rom.title}
            romHash={rom.romHash}
            systemId={rom.systemId}
            currentUser={currentUser}
            liveParty={liveParty}
            partnerParty={partnerParty}
            roomCode={activePartyCode}
            faintBanner={faintBanner}
            ramStatus={ramStatus}
            externalEncounters={syncedSoulLinkEncounters}
            partnerConnected={partyMembers.length > 1}
            onDismissFaintBanner={() => setFaintBanner(null)}
            onBroadcastFaint={(monName, routeName) => {
              void partySessionRef.current?.sendSoulLinkEvent('faint-alert', {
                pokemonName: monName,
                routeName,
              });
              flashStatus(`Soul Link faint recorded: ${monName} (${routeName}).`);
            }}
            onBroadcastEncounters={(next) => {
              void partySessionRef.current?.sendSoulLinkEvent('encounters-sync', next);
            }}
            onSoulLinkUpdated={onSoulLinkUpdated}
          />
        )}

        {activeRailTab === 'cloud' && (
          <div className="divide-y divide-[var(--border-hairline)] text-xs">
            {/* Storage Quota Meter */}
            <div className="py-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#F4F4F5] flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-[#22C55E]" strokeWidth={1.5} />
                  <span>Cloud ROM Quota</span>
                </span>
                <span className="text-[11px] text-[#A1A1AA] tabular-nums">
                  {(cloudQuotaBytesUsed / (1024 * 1024)).toFixed(1)} / 250 MB
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[#181A20] overflow-hidden border border-[var(--border-hairline)]">
                <div
                  className={`h-full transition-all duration-300 ${
                    cloudQuotaPct >= 90 ? 'bg-[#EF4444]' : 'bg-[#F97316]'
                  }`}
                  style={{ width: `${cloudQuotaPct}%` }}
                />
              </div>
              {onTriggerRomUpload && (
                <button
                  type="button"
                  onClick={onTriggerRomUpload}
                  className="w-full py-2 px-3 rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] font-semibold flex items-center justify-center gap-1.5 cursor-pointer tactile-press"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Insert ROM</span>
                </button>
              )}
            </div>

            {/* Flat Hairline ROM Rows with React Bits AnimatedList + HoldButton delete */}
            {roms.length === 0 ? (
              <div className="py-6 text-center text-[#71717A] space-y-2">
                <p>No additional cartridges in your vault yet.</p>
              </div>
            ) : (
              <AnimatedList
                items={roms.map((item) => ({
                  id: item.id,
                  title: item.title,
                  rom: item,
                }))}
                theme="dark"
                frame={false}
                width="100%"
                maxHeight={400}
                radius={10}
                gap={6}
                accentColor="#F97316"
                animation={performancePreset === 'low-end' ? 'none' : 'pop'}
                enableArrowNavigation={false}
                onItemSelect={(entry) => {
                  const target = (entry as { rom: RomEntry }).rom;
                  if (target && target.id !== rom.id && onLaunchRom) {
                    onLaunchRom(target);
                  }
                }}
                renderItem={(entry) => {
                  const item = (entry as { rom: RomEntry }).rom;
                  const isCurrent = item.id === rom.id;
                  const isSyncing = syncingRomId === item.id;
                  const sysLabel = CONSOLE_SYSTEMS[item.systemId]?.shortName ?? item.systemId;
                  return (
                    <div className="w-full py-1 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              item.cloudSyncStatus === 'synced'
                                ? 'bg-[#22C55E]'
                                : item.cloudSyncStatus === 'cloud-only'
                                ? 'bg-[#F97316]'
                                : 'bg-[#71717A]'
                            }`}
                          />
                          <span className="font-medium text-[#F4F4F5] truncate">{item.title}</span>
                          {isCurrent && (
                            <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-[#22C55E]/15 text-[#22C55E]">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[10px] text-[#71717A] tabular-nums">
                          {sysLabel} · {formatByteSize(item.fileSizeBytes)} ·{' '}
                          {item.cloudSyncStatus === 'synced'
                            ? 'Cached + Cloud'
                            : item.cloudSyncStatus === 'cloud-only'
                            ? 'Cloud Chunked'
                            : 'Local Only'}
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!isCurrent && onLaunchRom && (
                          <button
                            type="button"
                            onClick={() => onLaunchRom(item)}
                            className="px-2 py-1 rounded bg-[#22252E] hover:bg-[#F97316] hover:text-[#08090B] text-[10px] font-semibold cursor-pointer tactile-press"
                          >
                            Load
                          </button>
                        )}
                        {item.cloudSyncStatus === 'local' && onSyncRomToCloud && (
                          <button
                            type="button"
                            disabled={isSyncing}
                            onClick={() => onSyncRomToCloud(item)}
                            aria-label={`Upload ${item.title} to Cloud`}
                            className="p-1.5 rounded border border-[var(--border-hairline)] hover:border-[#22C55E] text-[#A1A1AA] hover:text-[#22C55E] cursor-pointer"
                          >
                            {isSyncing ? (
                              <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
                            ) : (
                              <CloudUpload className="w-3 h-3" strokeWidth={1.5} />
                            )}
                          </button>
                        )}
                        {!isCurrent && onDeleteRom && (
                          <HoldButton
                            size="sm"
                            holdTime={1000}
                            radius={8}
                            backgroundColor="#181A20"
                            fillColor="#EF4444"
                            textColor="#A1A1AA"
                            fillTextColor="#ffffff"
                            doneLabel="Removed"
                            onHold={() => onDeleteRom(item)}
                          >
                            Hold Del
                          </HoldButton>
                        )}
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      ref={stageWrapperRef}
      style={{ touchAction: 'none' }}
      className={`h-[100dvh] w-full overflow-hidden flex flex-col bg-[#08090B] text-[#F4F4F5] select-none ${
        performancePreset === 'low-end' ? 'low-end-mode' : ''
      } ${pseudoFullscreen ? 'fixed inset-0 z-50' : 'relative'}`}
    >
      <input
        ref={saveFileInputRef}
        type="file"
        accept=".sav,.srm,.state,.dsv,.eep,.fla,.sra"
        aria-label="Import save file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleImportSaveFile(file);
            e.target.value = '';
          }
        }}
      />

      {/* Slim 52px Spatial Top Command Bar (Desktop) */}
      <header className="hidden md:flex h-[52px] px-4 border-b border-[var(--border-hairline)] bg-[#101114] items-center justify-between gap-4 shrink-0 z-30">
        {/* Left: Geometric Emblem + Active Console & Cartridge Pill */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            disabled={exitingWithSave}
            onClick={() => void handleExitWithAutoSave()}
            aria-label="Save progress and return to library"
            className="w-8 h-8 rounded-lg border border-[var(--border-hairline)] bg-[#181A20] hover:bg-[#22252E] disabled:opacity-60 flex items-center justify-center text-[#A1A1AA] hover:text-white shrink-0 cursor-pointer tactile-press"
          >
            {exitingWithSave ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#F97316]" strokeWidth={1.5} />
            ) : (
              <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
            )}
          </button>

          <img
            src={BRAND_ICON_SRC}
            alt="alawiEMU mascot"
            className="w-6 h-6 object-contain pixelated shrink-0"
          />

          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--border-hairline)] bg-[#181A20] min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                coreReady && !isPaused ? 'bg-[#22C55E]' : 'bg-[#F59E0B]'
              }`}
            />
            <span className="text-[11px] font-semibold text-[#F97316] shrink-0">
              {sys.shortName}
            </span>
            <span className="text-xs font-medium text-[#F4F4F5] truncate max-w-[200px]">
              {rom.title}
            </span>
            <SessionTimer startMs={sessionStartMs} />
          </div>

          <ChiptuneOscilloscope active={coreReady && !isPaused} samplesRef={audioSamplesRef} />
        </div>

        {/* Center: Segmented Spatial Mode Switcher */}
        <nav
          aria-label="Workspace modes"
          className="hidden lg:flex items-center gap-1 p-1 rounded-full bg-[#181A20] border border-[var(--border-hairline)] text-xs font-medium"
        >
          <span className="px-3 py-1 rounded-full bg-[#F97316] text-[#08090B] font-semibold">
            Play Stage
          </span>
          <button
            type="button"
            onClick={() => void handleExitWithAutoSave('/library')}
            className="px-3 py-1 rounded-full text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            Cloud Library
          </button>
          <button
            type="button"
            onClick={() => void handleExitWithAutoSave('/party')}
            className="px-3 py-1 rounded-full text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            Party Room
          </button>
        </nav>

        {/* Right: Live Party Pill + Clean View + Insert ROM / Save Slot 1 */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setRailOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full border border-[var(--border-hairline)] bg-[#181A20] hover:bg-[#22252E] text-xs font-medium cursor-pointer tactile-press"
          >
            <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
            <span>{railOpen ? 'Hide Rail' : 'Party & Cloud'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowCanvasHud((v) => !v);
              setOpenPopover(null);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[var(--border-hairline)] bg-[#181A20] hover:bg-[#22252E] text-xs text-[#A1A1AA] hover:text-white cursor-pointer tactile-press"
          >
            {showCanvasHud ? (
              <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} />
            ) : (
              <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
            <span>{showCanvasHud ? 'Clean View' : 'Show Controls'}</span>
          </button>

          {onTriggerRomUpload && (
            <TactileButton
              type="button"
              onClick={onTriggerRomUpload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] text-xs font-semibold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Insert ROM</span>
            </TactileButton>
          )}
        </div>
      </header>

      {/* Main Theater Stage + Focused Right Command Rail */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
        <div
          ref={viewportAreaRef}
          onPointerDown={() => setMobileHudVisible(true)}
          className={`flex-1 min-w-0 min-h-0 flex flex-col items-center relative bg-[#08090B] overflow-hidden ${
            isTouchDevice && isPortrait
              ? 'justify-start'
              : 'justify-center'
          }`}
          style={{
            paddingTop: 'max(env(safe-area-inset-top), 0px)',
            paddingLeft: 'env(safe-area-inset-left)',
            paddingRight: 'env(safe-area-inset-right)',
            paddingBottom: isTouchDevice && isPortrait ? 'env(safe-area-inset-bottom)' : undefined,
          }}
        >
          {/* Spacer on mobile portrait so game screen never clips behind floating top HUD / notch */}
          {isTouchDevice && isPortrait && (
            <div className="h-14 w-full shrink-0" aria-hidden="true" />
          )}

          {/* Dismissible Mobile Gamepad Recommendation Banner */}
          {isTouchDevice && !inputs.gamepadConnected && !gamepadTipDismissed && coreReady && (
            <div className="md:hidden z-20 mx-3 mb-2 px-3 py-1.5 rounded-full bg-[#181A20]/90 border border-white/10 text-[11px] text-[#E4E4E7] flex items-center gap-2 max-w-[92vw]">
              <Gamepad2 className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
              <span className="truncate">Tip: Connect a Bluetooth controller for the best mobile play.</span>
              <button
                type="button"
                aria-label="Dismiss controller tip"
                onClick={() => {
                  setGamepadTipDismissed(true);
                  try {
                    localStorage.setItem('alawiemu_gamepad_tip_dismissed', '1');
                  } catch {
                    // Ignore storage error
                  }
                }}
                className="text-[#A1A1AA] hover:text-white shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {/* Static Subtle Console Glow behind viewport (zero GPU readback) */}
          {performancePreset !== 'low-end' && coreReady && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-25"
              style={{
                background:
                  'radial-gradient(circle at 50% 48%, rgba(249, 115, 22, 0.22) 0%, rgba(8, 9, 11, 0) 68%)',
              }}
            />
          )}

          {/* Mobile Delta-Style Floating Safe-Area HUD */}
          <div
            className={`md:hidden fixed top-0 inset-x-0 z-30 px-3 pointer-events-none flex items-center justify-between transition-all duration-200 ${
              mobileHudVisible || !coreReady ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
            }`}
            style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
          >
            <div className="pointer-events-auto mt-2 flex items-center gap-1.5 liquid-glass rounded-full px-2 py-1">
              <button
                type="button"
                disabled={exitingWithSave}
                onClick={() => void handleExitWithAutoSave()}
                aria-label="Save progress and return to library"
                className="w-8 h-8 rounded-full flex items-center justify-center text-white/90 hover:bg-white/15 cursor-pointer"
              >
                {exitingWithSave ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#F97316]" strokeWidth={1.5} />
                ) : (
                  <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
                )}
              </button>
              <span className="max-w-[115px] truncate text-[11px] font-semibold text-[#F4F4F5] pr-1">
                {rom.title}
              </span>
            </div>

            <div className="pointer-events-auto mt-2 flex items-center gap-1 liquid-glass rounded-full px-1.5 py-1">
              {sys.id !== '3ds' && (
                <>
                  <button
                    type="button"
                    disabled={!coreReady || savingNow}
                    onClick={() => void handleQuickSave(false)}
                    aria-label="Save Slot 1"
                    className="w-8 h-8 rounded-full bg-[#F97316] text-[#08090B] flex items-center justify-center disabled:opacity-45 cursor-pointer"
                  >
                    {savingNow ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    ) : justSaved ? (
                      <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                    ) : (
                      <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!coreReady}
                    onClick={handleCycleFastForward}
                    aria-label="Cycle fast-forward speed"
                    className={`px-2 h-8 rounded-full text-[11px] font-semibold flex items-center gap-0.5 cursor-pointer disabled:opacity-45 ${
                      fastForwardSpeed > 1 ? 'bg-white/20 text-[#F97316]' : 'text-white/85'
                    }`}
                  >
                    <FastForward className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{fastForwardSpeed}x</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                aria-label={isFullscreen || pseudoFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                className="w-8 h-8 rounded-full flex items-center justify-center text-white/90 hover:bg-white/15 cursor-pointer"
              >
                {isFullscreen || pseudoFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                )}
              </button>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open party, saves, and settings"
                className="w-8 h-8 rounded-full flex items-center justify-center text-white/90 hover:bg-white/15 cursor-pointer"
              >
                <Settings2 className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="liquid-glass absolute top-[calc(3.5rem+env(safe-area-inset-top))] md:top-3 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full text-xs font-medium text-[#F4F4F5] flex items-center gap-2 whitespace-nowrap max-w-[92vw] truncate"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F97316] shrink-0" strokeWidth={1.5} />
              <span className="truncate">{statusMessage}</span>
            </div>
          )}

          {/* Hidden demo canvas host */}
          <div ref={demoCanvasSlotRef} className="hidden" aria-hidden="true" />

          <CartridgeInsertFrame
            keyId={rom.id}
            className={`w-full h-full flex justify-center min-h-0 relative z-10 ${
              isTouchDevice && isPortrait ? 'items-start pt-1' : 'items-center'
            }`}
          >
            {sys.id === '3ds' ? (
              <div className="max-w-lg mx-4 rounded-xl border border-[var(--border-hairline)] bg-[#181A20] p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-[#F59E0B] shrink-0 mt-0.5" strokeWidth={1.5} />
                  <div>
                    <h2 className="font-display text-lg font-bold">
                      3DS Low-End Device Protection Notice
                    </h2>
                    <p className="mt-1.5 text-sm text-[#A1A1AA] leading-relaxed">
                      Parsed 3DS cartridge header ({rom.regionHint} · {rom.romHash.slice(0, 12)}). Full 3DS hardware acceleration exceeds low-end browser memory budgets.
                    </p>
                  </div>
                </div>
              </div>
            ) : engineError ? (
              <div className="max-w-md mx-4 rounded-xl border border-[#EF4444]/40 bg-[#181A20] p-6 space-y-3 text-sm text-[#FCA5A5]">
                <p>{engineError}</p>
                <button
                  type="button"
                  onClick={() => setBootNonce((n) => n + 1)}
                  className="px-3.5 py-2 rounded-lg bg-[#F97316] text-[#08090B] text-xs font-semibold cursor-pointer tactile-press"
                >
                  Retry Boot
                </button>
              </div>
            ) : (
              <div
                style={stageBoxStyle}
                onPointerDown={(e) => {
                  if (!sys.dualScreen || !coreReady) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  if (rect.width <= 0 || rect.height <= 0) return;
                  const normX = (e.clientX - rect.left) / rect.width;
                  const normY = (e.clientY - rect.top) / rect.height;
                  engine.syncTouchInput(true, normX, normY);
                }}
                onPointerMove={(e) => {
                  if (!sys.dualScreen || !coreReady || e.buttons === 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  if (rect.width <= 0 || rect.height <= 0) return;
                  const normX = (e.clientX - rect.left) / rect.width;
                  const normY = (e.clientY - rect.top) / rect.height;
                  engine.syncTouchInput(true, normX, normY);
                }}
                onPointerUp={() => {
                  if (sys.dualScreen) engine.syncTouchInput(false, 0, 0);
                }}
                onPointerCancel={() => {
                  if (sys.dualScreen) engine.syncTouchInput(false, 0, 0);
                }}
                className={`relative overflow-hidden bg-black transition-transform duration-300 shadow-[0_24px_64px_rgba(0,0,0,0.85)] ${
                  isTouchDevice ? 'rounded-lg' : 'rounded-xl border border-[var(--border-specular)]'
                } ${activeCrowdEffect === 'flip-screen' ? 'rotate-180' : ''} ${
                  activeCrowdEffect === 'dmg-green'
                    ? 'sepia hue-rotate-[55deg] saturate-150 contrast-125'
                    : ''
                }`}
              >
                <div ref={libretroHostRef} className="w-full h-full flex items-center justify-center" />

                {shader === 'crt' && (
                  <div className="pointer-events-none absolute inset-0 shader-crt opacity-70" />
                )}
                {shader === 'lcd' && (
                  <div className="pointer-events-none absolute inset-0 shader-lcd opacity-65" />
                )}

                {!coreReady && (
                  <div className="absolute inset-0 z-10 bg-[#08090B]/92 flex flex-col items-center justify-center gap-3 px-6 text-center">
                    <Loader2 className="w-6 h-6 animate-spin text-[#F97316]" strokeWidth={1.5} />
                    <span className="text-xs text-[#F4F4F5]">{bootMessage}</span>
                    {chunkProgress && (
                      <div className="w-56 h-1.5 rounded-full bg-[#181A20] overflow-hidden border border-[var(--border-hairline)]">
                        <div
                          className="h-full bg-[#F97316] transition-all duration-150"
                          style={{ width: `${chunkProgress.percent}%` }}
                        />
                      </div>
                    )}
                  </div>
                )}

                {bootTheatreVisible && (
                  <div
                    onClick={() => setBootTheatreVisible(false)}
                    className="absolute inset-0 z-20 bg-[#08090B] flex flex-col items-center justify-center gap-2 cursor-pointer"
                  >
                    <div className="w-3/4 h-[2px] bg-[#22C55E] animate-pulse" />
                    <span className="text-[11px] text-[#22C55E] tracking-widest uppercase">
                      {sys.shortName} · ALAWIEMU CORE READY
                    </span>
                  </div>
                )}

                {activeCrowdEffect === 'confetti' && (
                  <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                    <div className="px-3 py-1.5 rounded-md bg-[#F97316] text-[#08090B] text-xs font-bold animate-bounce">
                      CROWD CHEER
                    </div>
                  </div>
                )}
              </div>
            )}
          </CartridgeInsertFrame>

          {/* Opt-In Remote Stream PiP Cards */}
          {watchedStreams.size > 0 && (
            <div className="absolute top-14 md:top-4 right-4 z-20 flex flex-col gap-2">
              {Array.from(watchedStreams.entries()).map(([streamerId, stream]) => {
                const m = partyMembers.find((mem) => mem.userId === streamerId);
                return (
                  <RemoteStreamPipCard
                    key={streamerId}
                    streamerId={streamerId}
                    label={m?.displayName || 'Party Stream'}
                    stream={stream}
                    onStopWatching={(id) => partySessionRef.current?.stopWatchingStreamer(id)}
                  />
                );
              })}
            </div>
          )}

          {/* Integrated On-Canvas Liquid Glass Control Strip & Popovers (Desktop / Tablet) */}
          {showCanvasHud && !isTouchDevice ? (
            <div className="hidden md:flex absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex-col items-center gap-2 max-w-[96%]">
              {/* Active Popover Sheet */}
              {openPopover !== null && (
                <div className="liquid-glass-popover rounded-2xl p-4 w-[360px] max-w-[92vw] text-xs space-y-3">
                  <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                    <span className="font-display font-bold text-[#F4F4F5] capitalize">
                      {openPopover === 'video'
                        ? 'Video & Shaders'
                        : openPopover === 'settings'
                        ? 'Emulator Settings'
                        : openPopover === 'ports'
                        ? 'Controller Port Assignment'
                        : openPopover === 'saves'
                        ? 'Save & Load Slots'
                        : 'Audio Volume'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenPopover(null)}
                      aria-label="Close popover"
                      className="text-[#A1A1AA] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>

                  {openPopover === 'video' && (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <div className="text-[11px] text-[#A1A1AA]">Display Filter</div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: 'clean', label: 'Crisp Pixels' },
                              { id: 'crt', label: 'CRT Scanlines' },
                              { id: 'lcd', label: 'Handheld LCD' },
                            ] as const
                          ).map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setShader(item.id)}
                              className={`py-1.5 px-2 rounded-lg text-[11px] font-medium cursor-pointer tactile-press ${
                                shader === item.id
                                  ? 'bg-[#F97316] text-[#08090B] font-semibold'
                                  : 'bg-[#181A20] border border-[var(--border-hairline)] text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] text-[#A1A1AA]">Aspect Ratio</div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(['native', '4:3', '16:9', 'stretch'] as AspectMode[]).map((ratio) => (
                            <button
                              key={ratio}
                              type="button"
                              onClick={() => setAspectMode(ratio)}
                              className={`py-1.5 px-2 rounded-lg text-[11px] font-medium capitalize cursor-pointer tactile-press ${
                                aspectMode === ratio
                                  ? 'bg-[#F97316] text-[#08090B] font-semibold'
                                  : 'bg-[#181A20] border border-[var(--border-hairline)] text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              {ratio === 'stretch' ? 'Fill' : ratio}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] text-[#A1A1AA]">Render Resolution</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {([1, 2] as const).map((scale) => (
                            <button
                              key={scale}
                              type="button"
                              onClick={() => {
                                setResolutionScale(scale);
                                engine.setResolutionScale(scale);
                              }}
                              className={`py-1.5 px-2 rounded-lg text-[11px] cursor-pointer tactile-press ${
                                resolutionScale === scale
                                  ? 'bg-[#F97316] text-[#08090B] font-semibold'
                                  : 'bg-[#181A20] border border-[var(--border-hairline)] text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              {scale}x Native
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {openPopover === 'settings' && (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <div className="text-[11px] text-[#A1A1AA]">
                          Performance &amp; Frame-Skip
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['low-end', 'balanced', 'crisp'] as PerformancePreset[]).map((p) => {
                            const label =
                              p === 'low-end' ? 'Low-End' : p === 'balanced' ? 'Balanced' : 'Crisp';
                            return (
                              <button
                                key={p}
                                type="button"
                                onClick={() => onChangePreset(p)}
                                className={`py-1.5 px-2 rounded-lg text-[11px] font-medium cursor-pointer tactile-press ${
                                  performancePreset === p
                                    ? 'bg-[#F97316] text-[#08090B] font-semibold'
                                    : 'bg-[#181A20] border border-[var(--border-hairline)] text-[#A1A1AA] hover:text-white'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                        <div className="text-[10px] text-[#71717A] tabular-nums">
                          Auto Frame-Skip: {perfConfig.frameSkip} · Audio Buffer: {perfConfig.audioLatencyMs}ms
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] text-[#A1A1AA]">
                          Engine Watermark
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['boot-only', 'always', 'off'] as WatermarkMode[]).map((w) => (
                            <button
                              key={w}
                              type="button"
                              onClick={() => setWatermarkMode(w)}
                              className={`py-1.5 px-2 rounded-lg text-[11px] font-medium capitalize cursor-pointer tactile-press ${
                                watermarkMode === w
                                  ? 'bg-[#F97316] text-[#08090B] font-semibold'
                                  : 'bg-[#181A20] border border-[var(--border-hairline)] text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              {w}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
                        <span className="text-[11px] text-[#A1A1AA]">Auto-Save (This Game)</span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['inherit', 'on', 'off'] as PerGameAutoSaveMode[]).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                setAutoSaveMode(m);
                                setPerGameAutoSave(rom.romHash, m);
                                flashStatus(
                                  m === 'inherit'
                                    ? 'Auto-save follows global setting.'
                                    : m === 'on'
                                      ? 'Auto-save enabled for this game.'
                                      : 'Auto-save turned off for this game.'
                                );
                              }}
                              className={`py-1.5 px-2 rounded-lg text-[11px] font-medium capitalize cursor-pointer ${
                                autoSaveMode === m
                                  ? 'bg-[#F97316] text-[#08090B] font-semibold'
                                  : 'bg-[#181A20] border border-[var(--border-hairline)] text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              {m === 'inherit' ? 'Global' : m}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)] text-[11px] gap-2">
                        <span className="text-[#A1A1AA]">BIOS / Firmware</span>
                        <span
                          className={
                            biosStatus.status === 'required-missing'
                              ? 'text-[#F59E0B] font-semibold'
                              : 'text-[#22C55E] font-medium'
                          }
                        >
                          {biosStatus.label}
                        </span>
                      </div>

                      {biosStatus.status === 'required-missing' && onNavigate && (
                        <button
                          type="button"
                          onClick={() => void handleExitWithAutoSave('/settings')}
                          className="w-full py-1.5 px-3 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B] text-[11px] font-semibold cursor-pointer"
                        >
                          Upload BIOS in Settings
                        </button>
                      )}

                      {isOpticalSystem && (
                        <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
                          <span className="text-[11px] text-[#A1A1AA]">Multi-Disc Tray</span>
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                engine.toggleDiscTray();
                                flashStatus('Toggled disc tray.');
                              }}
                              className="py-1.5 px-2 rounded-lg text-[11px] bg-[#181A20] border border-[var(--border-hairline)] hover:border-[#F97316] cursor-pointer"
                            >
                              Eject
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                engine.prevDisc();
                                flashStatus('Switched to previous disc.');
                              }}
                              className="py-1.5 px-2 rounded-lg text-[11px] bg-[#181A20] border border-[var(--border-hairline)] hover:border-[#F97316] cursor-pointer"
                            >
                              Prev
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                engine.nextDisc();
                                flashStatus('Switched to next disc.');
                              }}
                              className="py-1.5 px-2 rounded-lg text-[11px] bg-[#181A20] border border-[var(--border-hairline)] hover:border-[#F97316] cursor-pointer"
                            >
                              Next
                            </button>
                          </div>
                        </div>
                      )}

                      {isComputerSystem && (
                        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)] text-[11px]">
                          <span className="text-[#A1A1AA]">Keyboard Capture</span>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !keyboardCapture;
                              setKeyboardCapture(next);
                              engine.setKeyboardPassthrough(next);
                              flashStatus(next ? 'Keyboard passthrough ON.' : 'Keyboard passthrough OFF.');
                            }}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                              keyboardCapture
                                ? 'bg-[#22C55E] text-[#08090B]'
                                : 'bg-[#181A20] border border-[var(--border-hairline)] text-[#A1A1AA]'
                            }`}
                          >
                            {keyboardCapture ? 'ON' : 'OFF'}
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenPopover(null);
                            setToolsModal('cheats');
                          }}
                          className="py-2 px-3 rounded-lg border border-[var(--border-hairline)] bg-[#181A20] hover:border-[#F97316] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Layers className="w-3.5 h-3.5 text-[#F97316]" strokeWidth={1.5} />
                          <span>Cheats ({activeCheatCount})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenPopover(null);
                            setToolsModal('xray');
                          }}
                          className="py-2 px-3 rounded-lg border border-[var(--border-hairline)] bg-[#181A20] hover:border-[#22C55E] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Crosshair className="w-3.5 h-3.5 text-[#22C55E]" strokeWidth={1.5} />
                          <span>RAM X-Ray</span>
                        </button>
                      </div>

                      <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#A1A1AA]">
                          Hard Console Reset
                        </span>
                        <HoldButton
                          size="sm"
                          holdTime={1100}
                          radius={10}
                          backgroundColor="#181A20"
                          fillColor="#EF4444"
                          textColor="#F4F4F5"
                          fillTextColor="#ffffff"
                          doneLabel="Resetting..."
                          disabled={!coreReady}
                          onHold={() => {
                            engine.reset();
                            setOpenPopover(null);
                            flashStatus('Console hard reset.');
                          }}
                        >
                          Hold to Reset
                        </HoldButton>
                      </div>
                    </div>
                  )}

                  {openPopover === 'ports' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-4 gap-1.5">
                        {([1, 2, 3, 4] as const).map((port) => (
                          <button
                            key={port}
                            type="button"
                            onClick={() => {
                              setActivePort(port);
                              flashStatus(`Local input mapped to Port ${port}.`);
                            }}
                            className={`py-2 rounded-lg text-xs font-semibold cursor-pointer tactile-press ${
                              activePort === port
                                ? 'bg-[#F97316] text-[#08090B]'
                                : 'bg-[#181A20] border border-[var(--border-hairline)] text-[#A1A1AA] hover:text-white'
                            }`}
                          >
                            P{port}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-[#71717A]">
                        {inputs.gamepadConnected
                          ? `Gamepad: ${inputs.gamepadConnected}`
                          : 'Keyboard: Arrows, Z/X (B/A), A/S (Y/X), Enter (Start).'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowPortTester((v) => !v)}
                        className="w-full py-1.5 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[#181A20] hover:border-[#22C55E] text-[11px] font-medium text-[#A1A1AA] hover:text-white cursor-pointer"
                      >
                        {showPortTester ? 'Hide Controller Tester' : 'Test Gamepad & Keys'}
                      </button>
                      {showPortTester && (
                        <div className="pt-2 border-t border-[var(--border-hairline)]">
                          <ControllerTester compact />
                        </div>
                      )}
                    </div>
                  )}

                  {openPopover === 'saves' && (
                    <div className="max-h-96 overflow-y-auto pr-1">
                      {renderFoldableSavesManager(true)}
                    </div>
                  )}

                  {openPopover === 'volume' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[#A1A1AA]">Master Audio</span>
                        <span className="text-[#F4F4F5] tabular-nums">
                          {muted ? 'Muted' : `${Math.round(volume * 100)}%`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={muted ? 0 : volume}
                        onChange={(e) => handleVolumeChange(Number(e.target.value))}
                        className="w-full accent-[#F97316]"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Lightweight On-Canvas Control Strip (no SVG displacement filter over live canvas) */}
              <div className="max-w-full rounded-full bg-[#101217]/90 border border-white/12 px-2 py-1 shadow-xl">
                <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                  <button
                    type="button"
                    disabled={!coreReady}
                    onClick={handleTogglePlayPause}
                    aria-label={isPaused ? 'Play' : 'Pause'}
                    className="liquid-glass-btn h-8 px-2.5 rounded-full bg-[#F97316] text-[#08090B] font-semibold inline-flex items-center gap-1 text-xs disabled:opacity-40 cursor-pointer"
                  >
                    {isPaused ? (
                      <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
                    ) : (
                      <Pause className="w-3.5 h-3.5" strokeWidth={1.5} />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={!coreReady}
                    onClick={() => engine.reset()}
                    title="Reset Console"
                    aria-label="Reset Console"
                    className="liquid-glass-btn h-8 w-8 rounded-full hover:bg-white/10 text-[#F4F4F5] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>

                  <button
                    type="button"
                    disabled={!coreReady || !perfConfig.rewindEnabled}
                    onClick={() => engine.rewindStep()}
                    title="Rewind"
                    aria-label="Rewind"
                    className="liquid-glass-btn h-8 px-2 rounded-full hover:bg-white/10 text-[#F4F4F5] inline-flex items-center gap-1 text-[11px] disabled:opacity-40 cursor-pointer"
                  >
                    <span>Rewind</span>
                  </button>

                  <button
                    type="button"
                    disabled={!coreReady}
                    onClick={handleCycleFastForward}
                    aria-label="Fast forward speed"
                    className={`liquid-glass-btn h-8 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer ${
                      fastForwardSpeed > 1 ? 'bg-[#F97316]/20 text-[#FB923C]' : 'text-[#F4F4F5] hover:bg-white/10'
                    }`}
                  >
                    <FastForward className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{fastForwardSpeed}x</span>
                  </button>

                  <span className="h-4 w-px bg-[var(--border-hairline)] mx-0.5" />

                  <button
                    type="button"
                    onClick={() => setOpenPopover((p) => (p === 'video' ? null : 'video'))}
                    className={`liquid-glass-btn h-8 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      openPopover === 'video' ? 'bg-white/15 text-white' : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Video</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpenPopover((p) => (p === 'settings' ? null : 'settings'))}
                    className={`liquid-glass-btn h-8 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      openPopover === 'settings' ? 'bg-white/15 text-white' : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Emulator</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpenPopover((p) => (p === 'ports' ? null : 'ports'))}
                    className={`liquid-glass-btn h-8 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                      openPopover === 'ports' ? 'bg-white/15 text-white' : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    <Gamepad2 className="w-3.5 h-3.5 text-[#22C55E]" strokeWidth={1.5} />
                    <span>P{activePort}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpenPopover((p) => (p === 'saves' ? null : 'saves'))}
                    className={`liquid-glass-btn h-8 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      openPopover === 'saves' ? 'bg-white/15 text-white' : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    <Save className="w-3.5 h-3.5 text-[#F97316]" strokeWidth={1.5} />
                    <span>Saves</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpenPopover((p) => (p === 'volume' ? null : 'volume'))}
                    onDoubleClick={handleToggleMute}
                    aria-label="Volume"
                    className={`liquid-glass-btn h-8 w-8 rounded-full flex items-center justify-center cursor-pointer ${
                      openPopover === 'volume' ? 'bg-white/15 text-white' : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {muted ? (
                      <VolumeX className="w-3.5 h-3.5" strokeWidth={1.5} />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToggleFullscreen()}
                    aria-label={isFullscreen || pseudoFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                    className="liquid-glass-btn h-8 w-8 rounded-full text-[#A1A1AA] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    {isFullscreen || pseudoFullscreen ? (
                      <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            !isTouchDevice && (
              <button
                type="button"
                onClick={() => setShowCanvasHud(true)}
                className="hidden md:inline-flex items-center gap-1.5 absolute bottom-3 left-1/2 -translate-x-1/2 z-30 liquid-glass rounded-full px-3 py-1 text-[11px] text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <Eye className="w-3 h-3" strokeWidth={1.5} />
                <span>Show Controls</span>
              </button>
            )
          )}

          {/* Virtual Delta-Style Touch Overlay on Touch Devices */}
          <TouchPadOverlay
            visible={
              (isTouchDevice || touchState.editingTouchLayout) &&
              sys.id !== '3ds' &&
              !mobileDrawerOpen
            }
            editing={touchState.editingTouchLayout}
            landscape={!isPortrait}
            layout={touchState.touchLayout}
            profile={inputs.activeProfile}
            inputState={engine.input}
            onInputMaskChange={(mask) => engine.syncInputMask(mask)}
            onUpdateZone={touchState.updateTouchZone}
            onDoneEditing={() => touchState.setEditingTouchLayout(false)}
          />

          {/* Compact Toggleable In-Player Rex PIP */}
          {rexPipVisible && (
            <div className="hidden md:flex items-center gap-2.5 absolute bottom-16 right-4 z-10 liquid-glass rounded-xl px-2.5 py-2">
              <DinoSprite config={companionConfig} mood={rexPipMood} size={36} showBackground />
              <div className="max-w-[140px]">
                <div className="text-[10px] text-[#22C55E] uppercase tracking-wider">
                  {companionConfig.name || 'Rex'}
                </div>
                <div className="text-[11px] text-[#A1A1AA] truncate">
                  {rexPipNote || (coreReady ? 'Watching SRAM' : 'Booting')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRexPipVisible(false)}
                aria-label="Hide companion PIP"
                className="text-[#71717A] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>

        {/* Focused Right-Side Command Rail */}
        {railOpen && (
          <aside className="hidden md:flex md:w-[360px] lg:w-[380px] border-l border-[var(--border-hairline)] bg-[#101114] flex-col shrink-0 h-full overflow-hidden">
            {commandRailContent}
          </aside>
        )}
      </div>

      {/* Cheats & RAM X-Ray Modal (launched from On-Canvas Emulator Popover) */}
      {toolsModal !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="liquid-glass-sheet rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setToolsModal('cheats')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    toolsModal === 'cheats' ? 'bg-[#F97316] text-[#08090B]' : 'text-[#A1A1AA]'
                  }`}
                >
                  Cheats ({activeCheatCount})
                </button>
                <button
                  type="button"
                  onClick={() => setToolsModal('xray')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    toolsModal === 'xray' ? 'bg-[#F97316] text-[#08090B]' : 'text-[#A1A1AA]'
                  }`}
                >
                  RAM X-Ray
                </button>
              </div>
              <button
                type="button"
                onClick={() => setToolsModal(null)}
                aria-label="Close tools dialog"
                className="text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {toolsModal === 'cheats' ? (
                <>
                  {cheats.length === 0 ? (
                    <p className="text-[#71717A]">No cheats saved for this cartridge yet.</p>
                  ) : (
                    <div className="divide-y divide-[var(--border-hairline)]">
                      {cheats.map((cheat) => (
                        <div key={cheat.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium text-[#F4F4F5]">{cheat.name}</div>
                            <div className="text-[11px] text-[#71717A] break-all">
                              {cheat.codeValue}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleToggleCheat(cheat)}
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                                cheat.enabled
                                  ? 'bg-[#22C55E] text-[#08090B]'
                                  : 'bg-[#181A20] text-[#A1A1AA]'
                              }`}
                            >
                              {cheat.enabled ? 'Active' : 'Off'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRemoveCheat(cheat.id)}
                              aria-label="Delete cheat"
                              className="p-1 text-[#71717A] hover:text-[#EF4444] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={(e) => void handleAddCheat(e)}
                    className="pt-3 border-t border-[var(--border-hairline)] space-y-2.5"
                  >
                    <input
                      type="text"
                      value={newCheatName}
                      onChange={(e) => setNewCheatName(e.target.value)}
                      placeholder="Cheat description"
                      className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white"
                    />
                    <select
                      value={newCheatFormat}
                      onChange={(e) => setNewCheatFormat(e.target.value as CheatFormat)}
                      className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white"
                    >
                      <option value="action-replay">Action Replay (DS / GBA)</option>
                      <option value="gameshark">GameShark (GBA / N64 / PS1)</option>
                      <option value="cwcheat">CWCheat (PSP)</option>
                      <option value="game-genie">Game Genie (SNES / NES / GB)</option>
                    </select>
                    <textarea
                      rows={2}
                      value={newCheatCode}
                      onChange={(e) => setNewCheatCode(e.target.value)}
                      placeholder="Hex code"
                      className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white"
                    />
                    {cheatError && <p className="text-[#EF4444]">{cheatError}</p>}
                    <TactileButton
                      type="submit"
                      disabled={submittingCheat}
                      className="w-full py-2.5 rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] font-semibold cursor-pointer"
                    >
                      {submittingCheat ? 'Validating...' : 'Validate & Save Cheat'}
                    </TactileButton>
                  </form>
                </>
              ) : (
                <RamXRayPanel
                  coreReady={coreReady}
                  candidates={ramCandidates}
                  totalMatches={ramTotalMatches}
                  heapLength={ramHeapLength}
                  scanning={ramScanning}
                  frozenEntries={frozenRam}
                  onRunScan={handleRunRamScan}
                  onResetScan={() => {
                    setRamCandidates([]);
                    setRamTotalMatches(0);
                  }}
                  onWriteAddress={handleWriteRam}
                  onToggleFreeze={handleToggleFreezeRam}
                  onPublishCode={handlePublishRamCode}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Slide-Up Bottom Sheet for Command Rail + Mobile Video/Saves/Touch */}
      <SlideDrawer
        open={mobileDrawerOpen}
        onClose={() => setMobileDrawerOpen(false)}
        title="Command Rail & Controls"
      >
        <div className="flex flex-col h-full bg-[#101114]">
          <div className="p-4 border-b border-[var(--border-hairline)] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F4F4F5]">Touch Controls</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    touchState.setEditingTouchLayout(!touchState.editingTouchLayout);
                    setMobileDrawerOpen(false);
                  }}
                  className="px-2.5 py-1 rounded bg-[#F97316] text-[#08090B] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Move className="w-3 h-3" strokeWidth={1.5} />
                  <span>{touchState.editingTouchLayout ? 'Done' : 'Move Pad'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => touchState.resetTouchLayout(targetAlawiSystemId)}
                  className="px-2.5 py-1 rounded border border-[var(--border-hairline)] text-[#A1A1AA] cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-[11px] text-[#A1A1AA]">
              <label className="space-y-1">
                <span>Opacity ({Math.round(activeTouchOpacity * 100)}%)</span>
                <input
                  type="range"
                  min={0.25}
                  max={1}
                  step={0.05}
                  value={activeTouchOpacity}
                  onChange={(e) => touchState.setTouchGlobalOpacity(Number(e.target.value))}
                  className="w-full accent-[#F97316]"
                />
              </label>
              <label className="space-y-1">
                <span>Scale ({Math.round(activeTouchScale * 100)}%)</span>
                <input
                  type="range"
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={activeTouchScale}
                  onChange={(e) => touchState.setTouchGlobalScale(Number(e.target.value))}
                  className="w-full accent-[#F97316]"
                />
              </label>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={!coreReady || savingNow}
                onClick={() => void handleQuickSave(false)}
                className="flex-1 py-2 rounded-lg bg-[#F97316] text-[#08090B] text-xs font-semibold cursor-pointer"
              >
                Save Slot 1
              </button>
              {latestLoadableState && (
                <button
                  type="button"
                  disabled={!coreReady}
                  onClick={() => {
                    void handleLoadSlot(latestLoadableState);
                    setMobileDrawerOpen(false);
                  }}
                  className="flex-1 py-2 rounded-lg border border-[var(--border-hairline)] bg-[#181A20] text-xs font-semibold cursor-pointer"
                >
                  Load Latest
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  setToolsModal('cheats');
                }}
                className="px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[#181A20] text-xs font-semibold cursor-pointer"
              >
                Cheats
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0">{commandRailContent}</div>
        </div>
      </SlideDrawer>
    </div>
  );
};
