import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Cloud,
  Download,
  Eye,
  EyeOff,
  Gamepad2,
  Keyboard,
  Maximize2,
  Plus,
  Save,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  formatByteSize,
  getPerformancePresetConfig,
  validateCheatCode,
  type PerformancePreset,
  type SaveSlotRecord,
  type ShaderMode,
} from '../lib/emulatorLogic';
import {
  commitSaveSlot,
  deleteSaveSlot,
  detectDeviceLabel,
  getRomBinaryWithCloudFallback,
  listCheatsForRom,
  listSaves,
  removeCheatRecord,
  saveCheatRecord,
  touchRomLastPlayed,
  type RomEntry,
} from '../lib/localDb';
import { postGameSession } from '../lib/platformApi';
import type { UserAchievementRecord } from '../lib/platformTypes';
import type { CloudCheatRecord } from '../lib/supabase';
import { CONSOLE_SYSTEMS, type CheatFormat } from '../lib/systems';
import { CartridgeInsertFrame, SlideDrawer, TactileButton } from './MotionPrimitives';

type DrawerTab = 'saves' | 'cheats' | 'settings';
type AspectMode = 'native' | '4:3' | '16:9' | 'stretch';

interface EmulatorStageProps {
  rom: RomEntry;
  performancePreset: PerformancePreset;
  onChangePreset: (preset: PerformancePreset) => void;
  onBack: () => void;
  onRomCached?: () => void;
  onSavesUpdated: () => void;
  onAchievementsUnlocked: (records?: UserAchievementRecord[]) => void;
  onGamepadDetected: () => void;
  onCheatsCountChange: (count: number) => void;
}

function buildCoreIframeHtml(params: {
  romUrl: string;
  core: string;
  romName: string;
  shader: ShaderMode;
  preset: PerformancePreset;
}): string {
  const safeName = params.romName.replace(/[<>"'&]/g, '');
  const safeCore = params.core.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeUrl = params.romUrl;
  const threads = params.preset === 'crisp' && typeof SharedArrayBuffer !== 'undefined';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <style>
    html, body, #game { margin: 0; padding: 0; width: 100%; height: 100%; background: #0C0D0F; overflow: hidden; }
  </style>
</head>
<body>
  <div id="game"></div>
  <script>
    window.EJS_player = '#game';
    window.EJS_core = ${JSON.stringify(safeCore)};
    window.EJS_gameName = ${JSON.stringify(safeName)};
    window.EJS_gameUrl = ${JSON.stringify(safeUrl)};
    window.EJS_color = '#D4441F';
    window.EJS_startOnLoaded = true;
    window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
    window.EJS_threads = ${threads ? 'true' : 'false'};
    window.EJS_defaultOptions = {
      'shader': ${JSON.stringify(params.shader === 'crt' ? 'crt-easymode.glslp' : 'disabled')}
    };
  </script>
  <script src="https://cdn.emulatorjs.org/stable/data/loader.js"></script>
</body>
</html>`;
}

export const EmulatorStage: React.FC<EmulatorStageProps> = ({
  rom,
  performancePreset,
  onChangePreset,
  onBack,
  onRomCached,
  onSavesUpdated,
  onAchievementsUnlocked,
  onGamepadDetected,
  onCheatsCountChange,
}) => {
  const sys = CONSOLE_SYSTEMS[rom.systemId];
  const perfConfig = getPerformancePresetConfig(performancePreset);

  const [shader, setShader] = useState<ShaderMode>(perfConfig.recommendedShader);
  const [aspectMode, setAspectMode] = useState<AspectMode>('native');
  const [immersiveMode, setImmersiveMode] = useState(false);
  const [activeTab, setActiveTab] = useState<DrawerTab>('saves');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [connectedGamepad, setConnectedGamepad] = useState<string | null>(null);
  const [sessionSeconds, setSessionSeconds] = useState(0);

  const [saves, setSaves] = useState<SaveSlotRecord[]>([]);
  const [slotLabelInput, setSlotLabelInput] = useState('');
  const [cheats, setCheats] = useState<CloudCheatRecord[]>([]);
  const [newCheatName, setNewCheatName] = useState('');
  const [newCheatFormat, setNewCheatFormat] = useState<CheatFormat>(sys.defaultCheatFormat);
  const [newCheatCode, setNewCheatCode] = useState('');
  const [cheatError, setCheatError] = useState<string | null>(null);
  const [submittingCheat, setSubmittingCheat] = useState(false);

  const [wasmIframeSrcDoc, setWasmIframeSrcDoc] = useState<string | null>(null);
  const [wasmError, setWasmError] = useState<string | null>(null);
  const [bootMessage, setBootMessage] = useState<string>('Booting cartridge runtime...');

  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const saveFileInputRef = useRef<HTMLInputElement | null>(null);
  const unloggedSecondsRef = useRef(0);

  const activeCheatCount = useMemo(() => cheats.filter((c) => c.enabled).length, [cheats]);

  useEffect(() => {
    onCheatsCountChange(activeCheatCount);
  }, [activeCheatCount, onCheatsCountChange]);

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  const refreshVault = useCallback(async () => {
    const [loadedSaves, loadedCheats] = await Promise.all([
      listSaves(rom.romHash),
      listCheatsForRom(rom.romHash),
    ]);
    setSaves(loadedSaves);
    setCheats(loadedCheats);
  }, [rom.romHash]);

  useEffect(() => {
    refreshVault();
  }, [refreshVault]);

  // Automatic live playtime tracking & Currently Playing status lifecycle
  useEffect(() => {
    const deviceLabel = detectDeviceLabel();
    const localHour = new Date().getHours();
    let mounted = true;

    postGameSession({
      romHash: rom.romHash,
      romTitle: rom.title,
      systemId: rom.systemId,
      durationSeconds: 0,
      deviceLabel,
      localHour,
      isStart: true,
    })
      .then((res) => {
        if (mounted && res.newlyUnlocked.length > 0) {
          onAchievementsUnlocked(res.newlyUnlocked);
        }
      })
      .catch(() => {});

    const tick = window.setInterval(() => {
      setSessionSeconds((s) => s + 1);
      unloggedSecondsRef.current += 1;

      if (unloggedSecondsRef.current >= 30) {
        const chunk = unloggedSecondsRef.current;
        unloggedSecondsRef.current = 0;
        void touchRomLastPlayed(rom, chunk).catch(() => {});
        postGameSession({
          romHash: rom.romHash,
          romTitle: rom.title,
          systemId: rom.systemId,
          durationSeconds: chunk,
          deviceLabel,
          localHour: new Date().getHours(),
        })
          .then((res) => {
            if (mounted && res.newlyUnlocked.length > 0) {
              onAchievementsUnlocked(res.newlyUnlocked);
            }
          })
          .catch(() => {});
      }
    }, 1000);

    return () => {
      mounted = false;
      window.clearInterval(tick);
      const remaining = unloggedSecondsRef.current;
      unloggedSecondsRef.current = 0;
      if (remaining > 0) {
        void touchRomLastPlayed(rom, remaining).catch(() => {});
      }
      void postGameSession({
        romHash: rom.romHash,
        romTitle: rom.title,
        systemId: rom.systemId,
        durationSeconds: remaining,
        deviceLabel,
        localHour: new Date().getHours(),
        isEnd: true,
      }).catch(() => {});
    };
  }, [rom, onAchievementsUnlocked]);

  useEffect(() => {
    const onGamepadConnected = (e: GamepadEvent) => {
      setConnectedGamepad(e.gamepad.id);
      onGamepadDetected();
    };
    const onGamepadDisconnected = () => setConnectedGamepad(null);
    window.addEventListener('gamepadconnected', onGamepadConnected);
    window.addEventListener('gamepaddisconnected', onGamepadDisconnected);
    return () => {
      window.removeEventListener('gamepadconnected', onGamepadConnected);
      window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
    };
  }, [onGamepadDetected]);

  useEffect(() => {
    if (!sys.ejsCore) {
      setWasmIframeSrcDoc(null);
      return;
    }

    let revokedUrl: string | null = null;
    let cancelled = false;

    setBootMessage(
      rom.cloudSyncStatus === 'cloud-only'
        ? 'Downloading cartridge from your private alawiEMU Cloud Vault...'
        : 'Booting cartridge runtime...'
    );

    (async () => {
      const result = await getRomBinaryWithCloudFallback(rom);
      if (cancelled) return;
      if (!result.buffer) {
        setWasmError(
          result.error ||
            'ROM binary not found locally or in your Cloud Vault. Re-import this cartridge.'
        );
        return;
      }
      if (result.downloadedFromCloud) {
        flashStatus('Downloaded from alawiEMU Cloud Vault and cached offline.');
        onRomCached?.();
      }
      const blob = new Blob([result.buffer], { type: 'application/octet-stream' });
      revokedUrl = URL.createObjectURL(blob);
      setWasmError(null);
      setWasmIframeSrcDoc(
        buildCoreIframeHtml({
          romUrl: revokedUrl,
          core: sys.ejsCore!,
          romName: rom.title,
          shader,
          preset: performancePreset,
        })
      );
    })();

    return () => {
      cancelled = true;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [rom, sys.ejsCore, shader, performancePreset, flashStatus, onRomCached]);

  const handleImportSaveFile = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
    const slotNumber = Math.min(9, saves.length + 1);
    const saveType =
      file.name.toLowerCase().endsWith('.sav') || file.name.toLowerCase().endsWith('.srm')
        ? 'sram'
        : 'state';

    const saved = await commitSaveSlot({
      rom,
      slotNumber,
      slotLabel: slotLabelInput.trim() || undefined,
      saveType,
      payloadBase64: base64,
      byteSize: bytes.byteLength,
    });

    setSlotLabelInput('');
    await refreshVault();
    onSavesUpdated();
    flashStatus(
      saved.syncStatus === 'synced'
        ? `Synced "${saved.slotLabel || file.name}" to Cloud Save Vault (Slot 0${slotNumber}).`
        : `Stored "${saved.slotLabel || file.name}" locally in Slot 0${slotNumber} (${formatByteSize(saved.byteSize)}).`
    );
  };

  const handleDeleteSlot = async (slot: SaveSlotRecord) => {
    await deleteSaveSlot(slot);
    await refreshVault();
    onSavesUpdated();
    flashStatus(`Deleted Slot 0${slot.slotNumber}.`);
  };

  const handleExportSave = (slot: SaveSlotRecord) => {
    const binary = atob(slot.payloadBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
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
        id: `cheat-${crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)}`,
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
      setCheatError('Could not validate cheat code. Check connection and try again.');
    } finally {
      setSubmittingCheat(false);
    }
  };

  const handleRemoveCheat = async (id: string) => {
    await removeCheatRecord(id);
    await refreshVault();
    flashStatus('Removed cheat entry.');
  };

  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      stageWrapperRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const stageAspectStyle = useMemo<React.CSSProperties>(() => {
    if (aspectMode === 'stretch') {
      return { width: '100%', height: '100%', maxWidth: '1100px', minHeight: '420px' };
    }
    if (aspectMode === '16:9') {
      return { maxWidth: '920px', aspectRatio: '16 / 9' };
    }
    if (aspectMode === '4:3') {
      return { maxWidth: '760px', aspectRatio: '4 / 3' };
    }
    return {
      maxWidth: sys.dualScreen ? '480px' : '840px',
      aspectRatio: sys.aspectRatio,
    };
  }, [aspectMode, sys.aspectRatio, sys.dualScreen]);

  const formattedSessionTimer = `${String(Math.floor(sessionSeconds / 60)).padStart(2, '0')}:${String(
    sessionSeconds % 60
  ).padStart(2, '0')}`;

  const drawerContent = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-[#2B2F36] space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[#F4F4F5]">Console Deck</h2>
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Close console deck drawer"
            className="md:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-[#24272E] text-neutral-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Console deck sections"
          className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#111214] border border-[#24272E]"
        >
          {(
            [
              { id: 'saves', label: `Saves (${saves.length})` },
              { id: 'cheats', label: `Cheats (${activeCheatCount})` },
              { id: 'settings', label: 'Hardware' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => setActiveTab(t.id)}
              className={`py-2 px-2 min-h-[36px] rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#D4441F] text-white'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activeTab === 'saves' && (
          <div className="space-y-4">
            <p className="text-xs text-neutral-400 leading-relaxed">
              Name your save slot and upload exported <span className="font-mono">.sav</span>,{' '}
              <span className="font-mono">.srm</span>, or <span className="font-mono">.state</span> files to archive backups and sync via alawiEMU Cloud Sync.
            </p>

            <div className="space-y-2">
              <label htmlFor="save-slot-label" className="block text-xs text-neutral-400">
                Save Slot Name (optional)
              </label>
              <input
                id="save-slot-label"
                type="text"
                value={slotLabelInput}
                onChange={(e) => setSlotLabelInput(e.target.value)}
                maxLength={60}
                placeholder="e.g. Before Elite Four, Boss Checkpoint"
                className="w-full px-3 py-2 min-h-[38px] rounded-lg bg-[#111214] border border-[#2B2F36] text-xs text-white focus:border-[#D4441F] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => saveFileInputRef.current?.click()}
                className="w-full py-2.5 px-4 min-h-[44px] rounded-lg border border-dashed border-[#3A3F4A] hover:border-[#D4441F] bg-[#141619] text-xs font-medium text-neutral-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#FF7A52]" />
                <span>Upload .sav / .state to Cloud Save Vault</span>
              </button>
            </div>

            {saves.length === 0 ? (
              <div className="rounded-lg border border-[#24272E] bg-[#141619] p-5 text-center space-y-2">
                <Cloud className="w-5 h-5 text-neutral-500 mx-auto" />
                <p className="text-xs text-neutral-400">
                  No cloud saves bound to this cartridge yet. Export a save from the player bar and upload it here to sync across devices.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {saves.map((slot) => (
                  <li
                    key={slot.id}
                    className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-semibold text-[#F4F4F5] truncate">
                        {slot.slotLabel ? slot.slotLabel : `Slot 0${slot.slotNumber}`} · {slot.saveType.toUpperCase()}
                      </span>
                      <span
                        className={`text-[11px] font-mono shrink-0 ${
                          slot.syncStatus === 'synced' ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {slot.syncStatus === 'synced' ? 'Cloud Synced' : 'Local Vault'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-neutral-500 tabular-nums">
                      Slot 0{slot.slotNumber} · {formatByteSize(slot.byteSize)} ·{' '}
                      {new Date(slot.updatedAt).toLocaleString()}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleExportSave(slot)}
                        className="flex-1 py-1.5 px-2.5 min-h-[36px] rounded-md bg-[#24272E] hover:bg-[#323741] text-xs font-medium text-white flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download File</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSlot(slot)}
                        aria-label={`Delete Slot ${slot.slotNumber}`}
                        className="min-w-[36px] min-h-[36px] rounded-md border border-[#2B2F36] hover:border-red-500/60 hover:text-red-400 flex items-center justify-center text-neutral-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activeTab === 'cheats' && (
          <div className="space-y-5">
            <div className="space-y-2.5">
              {cheats.length === 0 ? (
                <p className="text-xs text-neutral-400 rounded-lg border border-[#24272E] bg-[#141619] p-4">
                  No cheats saved for this cartridge yet. Add Action Replay, GameShark, CWCheat, or Game Genie codes below.
                </p>
              ) : (
                cheats.map((cheat) => (
                  <div
                    key={cheat.id}
                    className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F4F4F5]">{cheat.name}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-neutral-400 break-all">
                        {cheat.codeValue}
                      </div>
                      <div className="mt-1 text-[11px] text-neutral-500">{cheat.codeFormat}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={cheat.enabled}
                        aria-label={`Toggle ${cheat.name}`}
                        onClick={() => handleToggleCheat(cheat)}
                        className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          cheat.enabled
                            ? 'bg-[#7C9A7A] text-[#111214] font-semibold'
                            : 'bg-[#24272E] text-neutral-400 hover:text-white'
                        }`}
                      >
                        {cheat.enabled ? 'Active' : 'Off'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveCheat(cheat.id)}
                        aria-label={`Delete cheat ${cheat.name}`}
                        className="min-w-[36px] min-h-[36px] rounded-md hover:bg-red-500/10 text-neutral-500 hover:text-red-400 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddCheat} className="pt-4 border-t border-[#24272E] space-y-3">
              <h3 className="text-xs font-semibold text-neutral-300">Add Cheat Code</h3>

              <div>
                <label htmlFor="cheat-name" className="block text-xs text-neutral-400 mb-1">
                  Description
                </label>
                <input
                  id="cheat-name"
                  type="text"
                  value={newCheatName}
                  onChange={(e) => setNewCheatName(e.target.value)}
                  placeholder="e.g. Max Coins"
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#111214] border border-[#2B2F36] text-xs text-white focus:border-[#D4441F] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="cheat-format" className="block text-xs text-neutral-400 mb-1">
                  Code Format
                </label>
                <select
                  id="cheat-format"
                  value={newCheatFormat}
                  onChange={(e) => setNewCheatFormat(e.target.value as CheatFormat)}
                  className="w-full px-3 py-2 min-h-[40px] rounded-lg bg-[#111214] border border-[#2B2F36] text-xs text-white focus:border-[#D4441F] focus:outline-none"
                >
                  <option value="action-replay">Action Replay (DS / GBA)</option>
                  <option value="gameshark">GameShark (GBA / N64 / PS1)</option>
                  <option value="cwcheat">CWCheat (PSP)</option>
                  <option value="game-genie">Game Genie (SNES / NES / GB)</option>
                </select>
              </div>

              <div>
                <label htmlFor="cheat-value" className="block text-xs text-neutral-400 mb-1">
                  Hex Code
                </label>
                <textarea
                  id="cheat-value"
                  rows={2}
                  value={newCheatCode}
                  onChange={(e) => setNewCheatCode(e.target.value)}
                  placeholder={
                    newCheatFormat === 'cwcheat'
                      ? '_L 0x20001234 0x000003E7'
                      : newCheatFormat === 'game-genie'
                      ? '7E00-01FF'
                      : '0202450C 000003E7'
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#111214] border border-[#2B2F36] font-mono text-xs text-white focus:border-[#D4441F] focus:outline-none"
                />
              </div>

              {cheatError && (
                <p role="alert" className="text-xs text-red-400">
                  {cheatError}
                </p>
              )}

              <TactileButton
                type="submit"
                disabled={submittingCheat}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 min-h-[42px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{submittingCheat ? 'Validating...' : 'Validate & Save Cheat'}</span>
              </TactileButton>
            </form>
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="space-y-5 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-neutral-200">Hardware Performance Profile</div>
              <div className="grid grid-cols-1 gap-2">
                {(['low-end', 'balanced', 'crisp'] as PerformancePreset[]).map((p) => {
                  const cfg = getPerformancePresetConfig(p);
                  const active = performancePreset === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onChangePreset(p)}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-[#D4441F] bg-[#D4441F]/10'
                          : 'border-[#2B2F36] bg-[#141619] hover:border-[#3E4450]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-medium text-[#F4F4F5]">
                        <span>{cfg.label}</span>
                        {active && <Check className="w-3.5 h-3.5 text-[#FF7A52]" />}
                      </div>
                      <p className="mt-1 text-[11px] text-neutral-400">{cfg.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-[#24272E]">
              <div className="font-semibold text-neutral-200">Aspect Ratio</div>
              <div className="grid grid-cols-4 gap-1.5">
                {(['native', '4:3', '16:9', 'stretch'] as AspectMode[]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setAspectMode(ratio)}
                    className={`py-2 px-1.5 min-h-[36px] rounded-lg border text-[11px] font-medium capitalize cursor-pointer ${
                      aspectMode === ratio
                        ? 'border-[#D4441F] bg-[#D4441F] text-white'
                        : 'border-[#2B2F36] bg-[#141619] text-neutral-400 hover:text-white'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-[#24272E]">
              <div className="font-semibold text-neutral-200">Display Filter</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['clean', 'lcd', 'crt'] as ShaderMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setShader(mode)}
                    className={`py-2 px-2 min-h-[38px] rounded-lg border text-xs font-medium capitalize cursor-pointer ${
                      shader === mode
                        ? 'border-[#D4441F] bg-[#D4441F] text-white'
                        : 'border-[#2B2F36] bg-[#141619] text-neutral-400 hover:text-white'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-[#24272E] space-y-2">
              <div className="font-semibold text-neutral-200 flex items-center gap-1.5">
                <Gamepad2 className="w-3.5 h-3.5 text-[#7C9A7A]" />
                <span>Controller Status</span>
              </div>
              <p className="text-[11px] text-neutral-400">
                {connectedGamepad
                  ? `Connected: ${connectedGamepad}`
                  : 'Connect any USB or Bluetooth controller, or use built-in touch and keyboard controls.'}
              </p>
            </div>

            <div className="pt-3 border-t border-[#24272E] space-y-1.5">
              <div className="font-semibold text-neutral-200 flex items-center gap-1.5">
                <Keyboard className="w-3.5 h-3.5 text-[#7C9A7A]" />
                <span>Quick Keyboard Controls</span>
              </div>
              <p className="text-[11px] text-neutral-400 font-mono">
                Arrow Keys: D-Pad · Z / X: A / B · Enter: Start · Shift: Select · Space: Fast Forward
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div ref={stageWrapperRef} className="min-h-screen flex flex-col bg-[#111214] text-[#F4F4F5]">
      <input
        ref={saveFileInputRef}
        type="file"
        accept=".sav,.srm,.state,.dsv,.eep,.fla,.sra"
        aria-label="Upload save file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            handleImportSaveFile(file);
            e.target.value = '';
          }
        }}
      />

      <header className="h-14 px-3 sm:px-5 border-b border-[#24272E] bg-[#15171B] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Return to library"
            className="min-w-[40px] min-h-[40px] rounded-lg border border-[#2B2F36] hover:bg-[#21242A] flex items-center justify-center text-neutral-300 shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-sm sm:text-base font-bold truncate">{rom.title}</h1>
            <div className="text-[11px] font-mono text-neutral-400 tabular-nums truncate">
              {sys.shortName} · {perfConfig.label} · Session {formattedSessionTimer}
              {activeCheatCount > 0 ? ` · ${activeCheatCount} cheat${activeCheatCount > 1 ? 's' : ''}` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <TactileButton
            type="button"
            onClick={() => saveFileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sync Save</span>
          </TactileButton>

          <button
            type="button"
            onClick={() => setImmersiveMode((v) => !v)}
            aria-label={immersiveMode ? 'Show console deck' : 'Enter immersive focus mode'}
            className="hidden md:inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-[#2B2F36] hover:bg-[#21242A] text-xs text-neutral-300 cursor-pointer"
          >
            {immersiveMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{immersiveMode ? 'Show Deck' : 'Focus'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label="Toggle fullscreen"
            className="hidden lg:flex min-w-[38px] min-h-[38px] rounded-lg border border-[#2B2F36] hover:bg-[#21242A] items-center justify-center text-neutral-300 cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open saves, cheats, and hardware settings"
            className="md:hidden inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-[#2B2F36] bg-[#191B1F] text-xs font-medium text-neutral-200 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Deck</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        <div className="flex-1 flex flex-col items-center justify-center p-3 sm:p-6 bg-[#0E0F12] relative">
          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="absolute top-4 left-1/2 -translate-x-1/2 z-20 px-3.5 py-2 rounded-lg bg-[#191B1F] border border-[#3A3F4A] text-xs font-medium text-[#F4F4F5] flex items-center gap-2 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#FF7A52]" />
              <span>{statusMessage}</span>
            </div>
          )}

          <CartridgeInsertFrame
            keyId={rom.id}
            className="w-full flex-1 flex items-center justify-center min-h-[320px]"
          >
            {sys.id === '3ds' ? (
              <div className="max-w-lg rounded-xl border border-[#2B2F36] bg-[#191B1F] p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-lg font-bold">
                      3DS Low-End Device Protection Notice
                    </h2>
                    <p className="mt-1.5 text-sm text-neutral-400 leading-relaxed">
                      alawiEMU parsed your Nintendo 3DS header (
                      <span className="font-mono text-xs text-neutral-200">
                        {rom.regionHint} · {rom.romHash.slice(0, 12)}
                      </span>
                      ). Full 3DS hardware acceleration requires sustained desktop WebGPU + 4GB+ RAM and would overwhelm low-end mobile browsers.
                    </p>
                  </div>
                </div>
                <p className="text-xs text-neutral-400">
                  You can still manage, validate, and sync your 3DS save files and Action Replay cheats in your Cloud Save Vault using the Console Deck panel.
                </p>
              </div>
            ) : wasmError ? (
              <div className="max-w-md rounded-xl border border-red-500/40 bg-[#191B1F] p-6 text-sm text-red-300">
                {wasmError}
              </div>
            ) : wasmIframeSrcDoc ? (
              <div
                className="relative rounded-xl overflow-hidden border border-[#2B2F36] bg-black w-full"
                style={stageAspectStyle}
              >
                <iframe
                  title={`${rom.title} Console Runtime`}
                  srcDoc={wasmIframeSrcDoc}
                  allow="autoplay; gamepad; fullscreen"
                  className="w-full h-full border-0"
                />
              </div>
            ) : (
              <div className="text-sm font-mono text-neutral-400">{bootMessage}</div>
            )}
          </CartridgeInsertFrame>
        </div>

        {!immersiveMode && (
          <aside className="hidden md:flex md:w-[370px] lg:w-[400px] border-l border-[#24272E] bg-[#191B1F] flex-col shrink-0 max-h-[calc(100vh-3.5rem)]">
            {drawerContent}
          </aside>
        )}
      </div>

      <SlideDrawer
        open={mobileDrawerOpen}
        onClose={() => setMobileDrawerOpen(false)}
        title="Console Deck"
      >
        {drawerContent}
      </SlideDrawer>
    </div>
  );
};
