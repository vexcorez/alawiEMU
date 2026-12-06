import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Crosshair,
  EyeOff,
  Gamepad2,
  Link2,
  Lock,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Tv,
  Unlock,
  Users,
  Zap,
} from 'lucide-react';
import type {
  CompanionConfig,
  PlatformUser,
  SoulLinkEncounter,
} from '../lib/platformTypes';
import {
  POKEMON_TYPES,
  analyzeSoulLinkViolations,
  detectPokemonRom,
  lookupSpeciesName,
} from '../lib/pokemonRam';
import { sanitizePlainText } from '../lib/romSanitizer';
import {
  createSupabasePartyRoom,
  fetchSupabaseSoulLink,
  getCurrentSupabaseUser,
  publishSupabaseActivityPost,
  upsertSupabaseSoulLink,
} from '../lib/supabase';
import type { SystemId } from '../lib/systems';
import {
  PartyRealtimeSession,
  generatePartyCode,
  type ControllerPortInputPacket,
  type ControllerPortNumber,
  type CrowdModifierType,
  type PartyChatMessage,
  type PartyMemberPresence,
} from '../lib/webrtcParty';
import { TactileButton } from './MotionPrimitives';

/* ============================================================================
 * 1. 60fps Chiptune Oscilloscope (Top Player Bezel)
 * ========================================================================== */

interface ChiptuneOscilloscopeProps {
  active: boolean;
  samplesRef: React.MutableRefObject<number[]>;
}

export const ChiptuneOscilloscope: React.FC<ChiptuneOscilloscopeProps> = ({
  active,
  samplesRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;

    const render = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = '#0D0F12';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(124, 154, 122, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      const live = samplesRef.current;
      const hasLiveSignal =
        active &&
        live.length >= 16 &&
        live.some((v) => Math.abs(v - 128) > 2);

      ctx.strokeStyle = active ? '#22C55E' : '#4B5563';
      ctx.lineWidth = 1.6;
      ctx.beginPath();

      const points = 48;
      phase += active ? 0.16 : 0.03;

      for (let i = 0; i < points; i++) {
        const x = (i / (points - 1)) * w;
        let norm = 0;
        if (hasLiveSignal) {
          const idx = Math.floor((i / points) * live.length);
          norm = (live[idx] - 128) / 128;
        } else if (active) {
          const sq = Math.sign(Math.sin(phase + i * 0.42)) * 0.22;
          const tri = Math.sin(phase * 1.7 + i * 0.25) * 0.18;
          norm = (sq + tri) * (0.45 + 0.55 * Math.sin(phase * 0.35));
        } else {
          norm = Math.sin(phase + i * 0.2) * 0.04;
        }
        const y = h / 2 + norm * (h * 0.38);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [active, samplesRef]);

  return (
    <div
      title="Live Chiptune Audio Oscilloscope"
      className="hidden lg:flex items-center gap-1.5 px-2 py-1 rounded-md border border-white/10 bg-[#0D0F12]"
    >
      <Activity className="w-3 h-3 text-[#22C55E] shrink-0" />
      <canvas
        ref={canvasRef}
        width={88}
        height={22}
        className="w-[88px] h-[22px] block rounded-sm"
      />
    </div>
  );
};

/* ============================================================================
 * 2. Interactive RAM X-Ray & Game Genie Studio
 * ========================================================================== */

export interface RamCandidate {
  addr: number;
  value: number;
}

export interface FrozenRamEntry {
  addr: number;
  value: number;
  byteWidth: 1 | 2;
}

interface RamXRayPanelProps {
  coreReady: boolean;
  candidates: RamCandidate[];
  totalMatches: number;
  heapLength: number;
  scanning: boolean;
  frozenEntries: FrozenRamEntry[];
  onRunScan: (params: {
    mode: 'exact' | 'increased' | 'decreased';
    value: number;
    byteWidth: 1 | 2;
    reset: boolean;
  }) => void;
  onResetScan: () => void;
  onWriteAddress: (addr: number, value: number, byteWidth: 1 | 2) => void;
  onToggleFreeze: (addr: number, value: number, byteWidth: 1 | 2) => void;
  onPublishCode: (params: {
    name: string;
    codeValue: string;
    addrHex: string;
  }) => Promise<void>;
}

export const RamXRayPanel: React.FC<RamXRayPanelProps> = ({
  coreReady,
  candidates,
  totalMatches,
  heapLength,
  scanning,
  frozenEntries,
  onRunScan,
  onResetScan,
  onWriteAddress,
  onToggleFreeze,
  onPublishCode,
}) => {
  const [scanMode, setScanMode] = useState<'exact' | 'increased' | 'decreased'>('exact');
  const [scanValue, setScanValue] = useState('99');
  const [byteWidth, setByteWidth] = useState<1 | 2>(1);
  const [editDrafts, setEditDrafts] = useState<Record<number, string>>({});
  const [publishName, setPublishName] = useState('');
  const [publishingAddr, setPublishingAddr] = useState<number | null>(null);
  const [publishedFeedback, setPublishedFeedback] = useState<string | null>(null);

  const frozenMap = useMemo(() => {
    const map = new Map<number, FrozenRamEntry>();
    for (const f of frozenEntries) map.set(f.addr, f);
    return map;
  }, [frozenEntries]);

  const handleScan = (reset: boolean) => {
    const num = Math.max(0, Math.min(byteWidth === 2 ? 65535 : 255, Number(scanValue) || 0));
    onRunScan({ mode: scanMode, value: num, byteWidth, reset });
  };

  const formatActionReplayCode = (addr: number, value: number, width: 1 | 2): string => {
    const addrHex = (addr & 0x00ffffff).toString(16).toUpperCase().padStart(6, '0');
    const prefix = width === 2 ? '01' : '00';
    const valHex = (value & (width === 2 ? 0xffff : 0xff))
      .toString(16)
      .toUpperCase()
      .padStart(8, '0');
    return `${prefix}${addrHex} ${valHex}`;
  };

  const handlePublish = async (addr: number, value: number) => {
    setPublishingAddr(addr);
    try {
      const codeValue = formatActionReplayCode(addr, value, byteWidth);
      const addrHex = `0x${addr.toString(16).toUpperCase()}`;
      const label =
        sanitizePlainText(publishName, 48) || `RAM Lock ${addrHex} = ${value}`;
      await onPublishCode({ name: label, codeValue, addrHex });
      setPublishName('');
      setPublishedFeedback(`Published "${label}" (${codeValue})`);
      window.setTimeout(() => setPublishedFeedback(null), 3200);
    } finally {
      setPublishingAddr(null);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-lg border border-white/10 bg-[#141619] p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#F4F4F5] flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5 text-[#F97316]" />
            <span>HEAPU8 Live RAM X-Ray</span>
          </span>
          <span className="text-[10px] text-neutral-400">
            {heapLength > 0 ? `${Math.round(heapLength / 1024)} KB heap` : 'Standby'}
          </span>
        </div>
        <p className="text-[11px] text-neutral-400 leading-relaxed">
          Scan live emulator memory for HP, rupees, lives, or timers. Narrow down addresses, poke or freeze values live, and publish working Action Replay / GameShark codes.
        </p>
      </div>

      <div className="rounded-lg border border-white/10 bg-[#141619] p-3 space-y-3">
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'exact', label: 'Equal To' },
              { id: 'decreased', label: 'Decreased' },
              { id: 'increased', label: 'Increased' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setScanMode(m.id)}
              className={`py-1.5 px-2 rounded-md text-[11px] font-medium cursor-pointer ${
                scanMode === m.id
                  ? 'bg-[#F97316] text-[#08090B]'
                  : 'bg-[#101217] text-neutral-400 hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <label htmlFor="ram-scan-val" className="block text-[11px] text-neutral-400 mb-1">
              {scanMode === 'exact' ? 'Target Value (Decimal)' : 'Delta (0 = any change)'}
            </label>
            <input
              id="ram-scan-val"
              type="number"
              min={0}
              max={byteWidth === 2 ? 65535 : 255}
              value={scanValue}
              onChange={(e) => setScanValue(e.target.value)}
              className="w-full px-2.5 py-2 min-h-[36px] rounded-md bg-[#101217] border border-white/10 text-white"
            />
          </div>
          <div>
            <label htmlFor="ram-width" className="block text-[11px] text-neutral-400 mb-1">
              Width
            </label>
            <select
              id="ram-width"
              value={byteWidth}
              onChange={(e) => setByteWidth(Number(e.target.value) === 2 ? 2 : 1)}
              className="w-full px-2 py-2 min-h-[36px] rounded-md bg-[#101217] border border-white/10 text-white"
            >
              <option value={1}>8-bit</option>
              <option value={2}>16-bit</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <TactileButton
            type="button"
            disabled={!coreReady || scanning}
            onClick={() => handleScan(candidates.length === 0)}
            className="flex-1 py-2 px-3 min-h-[38px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-[#08090B] font-semibold cursor-pointer"
          >
            {scanning
              ? 'Scanning HEAPU8...'
              : candidates.length > 0
              ? `Next Filter (${totalMatches.toLocaleString()})`
              : 'Run First Scan'}
          </TactileButton>
          {candidates.length > 0 && (
            <button
              type="button"
              onClick={onResetScan}
              title="Reset scan"
              className="px-2.5 py-2 min-h-[38px] rounded-lg border border-white/10 hover:border-neutral-400 text-neutral-300 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {publishedFeedback && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
          {publishedFeedback}
        </div>
      )}

      {frozenEntries.length > 0 && (
        <div className="rounded-lg border border-[#22C55E]/40 bg-[#141619] p-3 space-y-2">
          <div className="text-[11px] text-[#22C55E] flex items-center gap-1.5">
            <Lock className="w-3 h-3" />
            <span>Active Frozen Addresses ({frozenEntries.length})</span>
          </div>
          <div className="space-y-1.5">
            {frozenEntries.map((f) => (
              <div
                key={f.addr}
                className="flex items-center justify-between gap-2 text-[11px] bg-[#101217] px-2.5 py-1.5 rounded border border-white/10"
              >
                <span className="text-neutral-200">
                  0x{f.addr.toString(16).toUpperCase().padStart(6, '0')} = {f.value}
                </span>
                <button
                  type="button"
                  onClick={() => onToggleFreeze(f.addr, f.value, f.byteWidth)}
                  className="text-red-400 hover:text-red-300 cursor-pointer"
                >
                  Unfreeze
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] text-neutral-400">
          <span>
            Matches: {totalMatches.toLocaleString()}
            {totalMatches > candidates.length ? ` (showing ${candidates.length})` : ''}
          </span>
          <span>Live Poke &amp; Publish</span>
        </div>

        <input
          type="text"
          maxLength={48}
          value={publishName}
          onChange={(e) => setPublishName(e.target.value)}
          placeholder="Optional code name before publishing (e.g. Infinite HP)"
          className="w-full px-2.5 py-1.5 rounded-md bg-[#101217] border border-white/10 text-[11px] text-white"
        />

        {candidates.length === 0 ? (
          <div className="rounded-lg border border-white/10 bg-[#141619] p-4 text-center text-neutral-500">
            Run a scan while the game is playing to inspect live memory addresses.
          </div>
        ) : (
          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
            {candidates.slice(0, 32).map((row) => {
              const draft = editDrafts[row.addr] ?? String(row.value);
              const isFrozen = frozenMap.has(row.addr);
              const numericVal = Math.max(
                0,
                Math.min(byteWidth === 2 ? 65535 : 255, Number(draft) || 0)
              );
              return (
                <div
                  key={row.addr}
                  className="rounded-lg border border-white/10 bg-[#141619] p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#FB923C] font-semibold">
                      0x{row.addr.toString(16).toUpperCase().padStart(6, '0')}
                    </span>
                    <span className="text-neutral-400">Now: {row.value}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={byteWidth === 2 ? 65535 : 255}
                      value={draft}
                      onChange={(e) =>
                        setEditDrafts((prev) => ({ ...prev, [row.addr]: e.target.value }))
                      }
                      className="w-20 px-2 py-1 rounded bg-[#101217] border border-white/10 text-white"
                    />
                    <button
                      type="button"
                      onClick={() => onWriteAddress(row.addr, numericVal, byteWidth)}
                      className="px-2 py-1 rounded bg-[#24272E] hover:bg-[#323741] text-white font-medium cursor-pointer"
                    >
                      Set
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFreeze(row.addr, numericVal, byteWidth)}
                      className={`px-2 py-1 rounded font-medium inline-flex items-center gap-1 cursor-pointer ${
                        isFrozen
                          ? 'bg-[#22C55E] text-[#111214]'
                          : 'border border-white/10 text-neutral-300'
                      }`}
                    >
                      {isFrozen ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      <span>{isFrozen ? 'Frozen' : 'Freeze'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={publishingAddr === row.addr}
                      onClick={() => void handlePublish(row.addr, numericVal)}
                      title="Save cheat & publish to Community"
                      className="ml-auto px-2 py-1 rounded bg-[#F97316]/90 hover:bg-[#F97316] text-[#08090B] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Code2 className="w-3 h-3" />
                      <span>Publish</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. Pokémon Soul Link & Nuzlocke Companion HUD
 * ========================================================================== */

export interface LivePartyMon {
  speciesId: number;
  level: number;
  hp: number;
  maxHp: number;
}

interface SoulLinkPanelProps {
  romTitle: string;
  romHash: string;
  systemId: SystemId;
  currentUser: PlatformUser | null;
  liveParty: LivePartyMon[];
  partnerParty: LivePartyMon[];
  roomCode: string;
  faintBanner: string | null;
  ramStatus?: 'reading' | 'waiting' | 'unsupported';
  externalEncounters?: SoulLinkEncounter[];
  partnerConnected?: boolean;
  onDismissFaintBanner: () => void;
  onBroadcastFaint: (monName: string, routeName: string) => void;
  onBroadcastEncounters?: (encounters: SoulLinkEncounter[]) => void;
  onSoulLinkUpdated?: () => void;
}

const readLocalSoulLinkCache = (cleanCode: string): SoulLinkEncounter[] => {
  if (typeof window === 'undefined' || !cleanCode) return [];
  try {
    const raw = window.localStorage.getItem(`alawiemu-soullink-${cleanCode}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SoulLinkEncounter[]) : [];
  } catch {
    return [];
  }
};

const writeLocalSoulLinkCache = (cleanCode: string, encounters: SoulLinkEncounter[]): void => {
  if (typeof window === 'undefined' || !cleanCode) return;
  try {
    window.localStorage.setItem(`alawiemu-soullink-${cleanCode}`, JSON.stringify(encounters));
  } catch {
    // Ignore storage quota errors
  }
};

export const SoulLinkPanel: React.FC<SoulLinkPanelProps> = ({
  romTitle,
  romHash,
  systemId,
  currentUser,
  liveParty,
  partnerParty,
  roomCode,
  faintBanner,
  ramStatus = 'waiting',
  externalEncounters,
  partnerConnected = false,
  onDismissFaintBanner,
  onBroadcastFaint,
  onBroadcastEncounters,
  onSoulLinkUpdated,
}) => {
  const detected = useMemo(() => detectPokemonRom(romTitle, systemId), [romTitle, systemId]);
  const [linkCode, setLinkCode] = useState(roomCode || 'SOUL01');
  const [partnerName, setPartnerName] = useState('Partner');
  const [encounters, setEncounters] = useState<SoulLinkEncounter[]>(() =>
    readLocalSoulLinkCache((roomCode || 'SOUL01').toUpperCase())
  );
  const [routeInput, setRouteInput] = useState('');
  const [p1Catch, setP1Catch] = useState('');
  const [p1Type, setP1Type] = useState('Water');
  const [p2Catch, setP2Catch] = useState('');
  const [p2Type, setP2Type] = useState('Fire');
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [sharingRecap, setSharingRecap] = useState(false);

  const analysis = useMemo(() => analyzeSoulLinkViolations(encounters), [encounters]);

  const loadSoulLink = async (code: string) => {
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) return;
    const localCached = readLocalSoulLinkCache(cleanCode);
    const remote = await fetchSupabaseSoulLink(cleanCode);
    if (remote && remote.encounters.length > 0) {
      setEncounters(remote.encounters);
      writeLocalSoulLinkCache(cleanCode, remote.encounters);
      setSyncStatus(`Synced Soul Link ${cleanCode} (${remote.encounters.length} pairs).`);
    } else if (localCached.length > 0) {
      setEncounters(localCached);
      setSyncStatus(`Loaded ${localCached.length} cached pairs for ${cleanCode}.`);
    } else {
      setEncounters([]);
      setSyncStatus(`Ready to start Soul Link ${cleanCode}.`);
    }
  };

  useEffect(() => {
    const targetCode = roomCode || 'SOUL01';
    if (roomCode) {
      setLinkCode(roomCode);
    }
    void loadSoulLink(targetCode);
  }, [roomCode]);

  useEffect(() => {
    if (!externalEncounters) return;
    const cleanCode = linkCode.trim().toUpperCase() || 'SOUL01';
    setEncounters(externalEncounters);
    writeLocalSoulLinkCache(cleanCode, externalEncounters);
    setSyncStatus(`Partner updated ${externalEncounters.length} linked pairs.`);
  }, [externalEncounters, linkCode]);

  const persistSession = async (nextEncounters: SoulLinkEncounter[]) => {
    const cleanCode = linkCode.trim().toUpperCase() || 'SOUL01';
    writeLocalSoulLinkCache(cleanCode, nextEncounters);
    onBroadcastEncounters?.(nextEncounters);
    const sbUser = await getCurrentSupabaseUser();
    if (sbUser) {
      const res = await upsertSupabaseSoulLink(sbUser, {
        roomCode: cleanCode,
        romTitle,
        encounters: nextEncounters,
        status: 'active',
      });
      setSyncStatus(
        res.ok
          ? partnerConnected
            ? `Live + Cloud synced (${cleanCode}).`
            : `Cloud synced (${cleanCode}).`
          : res.error || 'Saved locally.'
      );
    } else {
      setSyncStatus(partnerConnected ? 'Live synced (local cache).' : 'Saved locally (sign in for cloud sync).');
    }
    onSoulLinkUpdated?.();
  };

  const handleAddPair = async (e: React.FormEvent) => {
    e.preventDefault();
    const route = sanitizePlainText(routeInput, 36);
    const mon1 = sanitizePlainText(p1Catch, 28);
    if (!route || !mon1) return;

    const mon2 = sanitizePlainText(p2Catch, 28) || 'Pending';
    const next: SoulLinkEncounter[] = [
      {
        id: `enc-${Date.now().toString(36)}`,
        routeName: route,
        hostSpecies: mon1,
        hostNickname: mon1,
        hostPrimaryType: p1Type,
        partnerSpecies: mon2,
        partnerNickname: mon2,
        partnerPrimaryType: p2Type,
        status: 'alive',
        updatedAt: new Date().toISOString(),
      },
      ...encounters,
    ];
    setEncounters(next);
    setRouteInput('');
    setP1Catch('');
    setP2Catch('');
    await persistSession(next);
  };

  const handleToggleFainted = async (id: string) => {
    const target = encounters.find((e) => e.id === id);
    const next: SoulLinkEncounter[] = encounters.map((e) =>
      e.id === id
        ? { ...e, status: e.status === 'alive' ? 'fainted' : 'alive', updatedAt: new Date().toISOString() }
        : e
    );
    setEncounters(next);
    if (target && target.status === 'alive') {
      onBroadcastFaint(`${target.hostSpecies} & ${target.partnerSpecies}`, target.routeName);
    }
    await persistSession(next);
  };

  const handleDeleteEncounter = async (id: string) => {
    const next = encounters.filter((e) => e.id !== id);
    setEncounters(next);
    await persistSession(next);
  };

  const handleShareRecap = async () => {
    const sbUser = await getCurrentSupabaseUser();
    if (!currentUser || !sbUser) {
      setSyncStatus('Sign in to publish your Soul Link recap to Community.');
      return;
    }
    setSharingRecap(true);
    try {
      await publishSupabaseActivityPost(sbUser, {
        username: currentUser.username,
        displayName: currentUser.displayName,
        postType: 'soul_link_recap',
        title: `${romTitle} Soul Link (${linkCode.toUpperCase()})`,
        body: `With ${partnerName}: ${analysis.activePairsCount} linked pairs alive, ${analysis.faintedPairsCount} fallen across ${encounters.length} routes.`,
        romHash,
        systemId,
        payload: {
          roomCode: linkCode.toUpperCase(),
          aliveCount: analysis.activePairsCount,
          faintedCount: analysis.faintedPairsCount,
        },
      });
      setSyncStatus('Published Soul Link recap to Community Feed!');
    } finally {
      setSharingRecap(false);
    }
  };

  return (
    <div className="divide-y divide-[var(--border-hairline)] text-xs">
      <div className="py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[#F4F4F5] flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5 text-[#F97316]" strokeWidth={1.5} />
            <span>Soul Link Sync</span>
          </span>
          <span className="text-[10px] text-[#22C55E]">
            {detected.isPokemon
              ? ramStatus === 'reading'
                ? `${detected.editionLabel} · Reading RAM`
                : `${detected.editionLabel} · Waiting for party`
              : 'Manual Link Mode'}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          <input
            type="text"
            maxLength={10}
            value={linkCode}
            onChange={(e) => setLinkCode(e.target.value.toUpperCase())}
            placeholder="CODE"
            className="col-span-2 px-2.5 py-1.5 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white uppercase"
          />
          <input
            type="text"
            maxLength={24}
            value={partnerName}
            onChange={(e) => setPartnerName(e.target.value)}
            placeholder="Partner"
            className="col-span-2 px-2.5 py-1.5 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white"
          />
          <button
            type="button"
            onClick={() => void loadSoulLink(linkCode)}
            className="px-2 py-1.5 rounded-lg bg-[#22252E] hover:bg-[#2A2E39] text-white font-medium cursor-pointer tactile-press"
          >
            Sync
          </button>
        </div>
        {syncStatus && <div className="text-[10px] text-[#A1A1AA]">{syncStatus}</div>}
      </div>

      {faintBanner && (
        <div
          role="alert"
          className="py-3 bg-[#EF4444]/10 px-2.5 text-[#FCA5A5] flex items-start justify-between gap-2"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" strokeWidth={1.5} />
            <div>
              <div className="font-bold text-[#EF4444]">SOUL LINK FAINT ALERT</div>
              <p className="text-[11px]">{faintBanner}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissFaintBanner}
            className="text-[10px] underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {analysis.duplicateTypes.length > 0 && (
        <div className="py-3 bg-[#F59E0B]/10 px-2.5 space-y-1">
          <div className="font-semibold text-[#F59E0B] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Primary Type Overlap</span>
          </div>
          <div className="text-[11px] text-[#FDE68A]">
            Duplicate active types:{' '}
            <span className="font-bold">{analysis.duplicateTypes.join(', ')}</span>
          </div>
        </div>
      )}

      {/* Live 6-Slot Linked Party Tracker */}
      <div className="py-3 space-y-2.5">
        <div className="flex items-center justify-between text-[11px] text-[#A1A1AA]">
          <span>Your Live Party</span>
          <span className="tabular-nums">{liveParty.length}/6</span>
        </div>
        {liveParty.length === 0 ? (
          <p className="text-[11px] text-[#71717A]">
            Waiting for active party struct in RAM...
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {liveParty.map((m, idx) => {
              const pct = m.maxHp > 0 ? Math.max(0, Math.min(100, (m.hp / m.maxHp) * 100)) : 0;
              const fainted = m.maxHp > 0 && m.hp === 0;
              return (
                <div
                  key={`${m.speciesId}-${idx}`}
                  className={`rounded-lg border px-2.5 py-2 space-y-1 ${
                    fainted
                      ? 'border-[#EF4444]/40 bg-[#EF4444]/10 opacity-75'
                      : 'border-[var(--border-hairline)] bg-[#101114]'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-[#F4F4F5] font-semibold truncate">
                      {lookupSpeciesName(m.speciesId)}
                    </span>
                    <span className="text-[#A1A1AA] tabular-nums">Lv{m.level}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#22252E] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        pct <= 20
                          ? 'bg-[#EF4444]'
                          : pct <= 50
                          ? 'bg-[#F59E0B]'
                          : 'bg-[#22C55E]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[9px] text-[#71717A] tabular-nums">
                    <span>
                      HP {m.hp}/{m.maxHp}
                    </span>
                    {fainted && <span className="text-[#EF4444] font-bold">FAINT</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {partnerParty.length > 0 && (
          <div className="pt-2.5 border-t border-[var(--border-hairline)] space-y-2">
            <div className="flex items-center justify-between text-[10px] text-[#FB923C]">
              <span>{partnerName}&apos;s Linked Party</span>
              <span className="tabular-nums">{partnerParty.length}/6</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {partnerParty.map((m, idx) => {
                const pct = m.maxHp > 0 ? Math.max(0, Math.min(100, (m.hp / m.maxHp) * 100)) : 0;
                const fainted = m.maxHp > 0 && m.hp === 0;
                return (
                  <div
                    key={`p2-${m.speciesId}-${idx}`}
                    className={`rounded-lg border px-2 py-1.5 space-y-1 ${
                      fainted
                        ? 'border-[#EF4444]/40 bg-[#EF4444]/10 opacity-75'
                        : 'border-[var(--border-hairline)] bg-[#101114]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="truncate text-[#F4F4F5]">
                        {lookupSpeciesName(m.speciesId)}
                      </span>
                      <span className="text-[#A1A1AA] tabular-nums">Lv{m.level}</span>
                    </div>
                    <div className="h-1 rounded-full bg-[#22252E] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          pct <= 20
                            ? 'bg-[#EF4444]'
                            : pct <= 50
                            ? 'bg-[#F59E0B]'
                            : 'bg-[#22C55E]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Add Linked Route Catch */}
      <form onSubmit={(e) => void handleAddPair(e)} className="py-3 space-y-2">
        <div className="font-semibold text-[#F4F4F5]">Link Route Encounter</div>
        <input
          type="text"
          value={routeInput}
          onChange={(e) => setRouteInput(e.target.value)}
          placeholder="Route / Area (e.g. Route 102)"
          className="w-full px-2.5 py-1.5 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white"
        />
        <div className="grid grid-cols-2 gap-1.5">
          <input
            type="text"
            value={p1Catch}
            onChange={(e) => setP1Catch(e.target.value)}
            placeholder="Your Catch"
            className="px-2 py-1.5 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white"
          />
          <select
            value={p1Type}
            onChange={(e) => setP1Type(e.target.value)}
            className="px-2 py-1.5 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white"
          >
            {POKEMON_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <input
            type="text"
            value={p2Catch}
            onChange={(e) => setP2Catch(e.target.value)}
            placeholder={`${partnerName}'s Catch`}
            className="px-2 py-1.5 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white"
          />
          <select
            value={p2Type}
            onChange={(e) => setP2Type(e.target.value)}
            className="px-2 py-1.5 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white"
          >
            {POKEMON_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          className="w-full py-2 rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer tactile-press"
        >
          <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Add Linked Pair</span>
        </button>
      </form>

      {/* Flat Encounter Rows */}
      <div className="divide-y divide-[var(--border-hairline)]">
        {encounters.map((enc) => (
          <div
            key={enc.id}
            className={`py-2.5 space-y-1 ${enc.status === 'fainted' ? 'opacity-65' : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#F4F4F5]">{enc.routeName}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleToggleFainted(enc.id)}
                  className={`px-2 py-0.5 rounded text-[10px] cursor-pointer ${
                    enc.status === 'alive'
                      ? 'bg-[#22C55E]/15 text-[#22C55E] border border-[#22C55E]/35'
                      : 'bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/35'
                  }`}
                >
                  {enc.status === 'alive' ? 'ALIVE' : 'FAINTED'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteEncounter(enc.id)}
                  aria-label="Remove route"
                  className="text-[#71717A] hover:text-[#EF4444] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="text-[#A1A1AA] truncate">
                P1: {enc.hostSpecies} <span className="text-[#71717A]">({enc.hostPrimaryType})</span>
              </div>
              <div className="text-[#A1A1AA] truncate">
                P2: {enc.partnerSpecies}{' '}
                <span className="text-[#71717A]">({enc.partnerPrimaryType})</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {encounters.length > 0 && (
        <div className="pt-3">
          <button
            type="button"
            disabled={sharingRecap}
            onClick={() => void handleShareRecap()}
            className="w-full py-2 px-3 rounded-lg border border-[var(--border-hairline)] hover:border-[#22C55E] text-[#F4F4F5] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer tactile-press"
          >
            <Share2 className="w-3.5 h-3.5 text-[#22C55E]" strokeWidth={1.5} />
            <span>{sharingRecap ? 'Publishing...' : 'Share Run Recap'}</span>
          </button>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 4. WebRTC Multi-Stream Couch Play & Opt-In Watch Party Rail
 * ========================================================================== */

interface PartyCoopPanelProps {
  romTitle: string;
  romHash: string;
  systemId: SystemId;
  currentUser: PlatformUser | null;
  companionConfig: CompanionConfig;
  initialPartyCode?: string | null;
  allowCrowdInterference: boolean;
  onToggleCrowdInterference: (next: boolean) => void;
  onAttachHostCanvasStream: () => MediaStream | null;
  onP2InputReceived: (keyIndex: number, pressed: boolean) => void;
  onPortInputReceived?: (port: ControllerPortNumber, keyIndex: number, pressed: boolean) => void;
  onRemoteStreamsChange?: (streams: Map<string, MediaStream>, members: PartyMemberPresence[]) => void;
  onPartnerPartyReceived?: (party: LivePartyMon[]) => void;
  onCrowdModifierReceived: (kind: CrowdModifierType, senderName: string) => void;
  onSoulLinkFaintReceived: (monName: string, routeName: string, senderName: string) => void;
  onSoulLinkEncountersReceived?: (encounters: SoulLinkEncounter[]) => void;
  onPartyConnected: (code: string, session: PartyRealtimeSession) => void;
  onPartyDisconnected: () => void;
}

export const PartyCoopPanel: React.FC<PartyCoopPanelProps> = ({
  romTitle,
  romHash,
  systemId,
  currentUser,
  companionConfig,
  initialPartyCode,
  allowCrowdInterference,
  onToggleCrowdInterference,
  onAttachHostCanvasStream,
  onP2InputReceived,
  onPortInputReceived,
  onRemoteStreamsChange,
  onPartnerPartyReceived,
  onCrowdModifierReceived,
  onSoulLinkFaintReceived,
  onSoulLinkEncountersReceived,
  onPartyConnected,
  onPartyDisconnected,
}) => {
  const [codeInput, setCodeInput] = useState(initialPartyCode || '');
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [members, setMembers] = useState<PartyMemberPresence[]>([]);
  const [watchedIds, setWatchedIds] = useState<Set<string>>(new Set());
  const [assignedPort, setAssignedPort] = useState<ControllerPortNumber | null>(null);
  const [targetHostId, setTargetHostId] = useState<string | null>(null);
  const [selectedHostId, setSelectedHostId] = useState<string | null>(null);
  const [chat, setChat] = useState<PartyChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [connectionNote, setConnectionNote] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [streamingLive, setStreamingLive] = useState(false);
  const sessionRef = useRef<PartyRealtimeSession | null>(null);
  const membersRef = useRef<PartyMemberPresence[]>([]);
  membersRef.current = members;

  const connectToRoom = async (roomCode: string) => {
    const cleanCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!cleanCode) return;

    await sessionRef.current?.destroy().catch(() => {});

    const userId = currentUser?.id || `guest-${Math.random().toString(36).slice(2, 8)}`;
    const username = currentUser?.username || 'guest';
    const displayName = currentUser?.displayName || 'Guest';

    const session = new PartyRealtimeSession(
      cleanCode,
      {
        userId,
        username,
        displayName,
        role: 'spectator',
        isStreaming: false,
        controllerPort: null,
        controllingHostId: null,
        nowPlayingTitle: romTitle,
        nowPlayingSystem: systemId,
        companion: companionConfig,
        joinedAt: new Date().toISOString(),
      },
      {
        onPresenceChange: (list) => {
          setMembers(list);
        },
        onChatMessage: (msg) => setChat((prev) => [...prev.slice(-40), msg]),
        onCrowdModifier: (mod) => onCrowdModifierReceived(mod.type, mod.senderName),
        onRemoteStreamsChange: (streams) => {
          setWatchedIds(new Set(streams.keys()));
          onRemoteStreamsChange?.(streams, membersRef.current);
        },
        onSoulLinkEvent: (ev) => {
          if (ev.type === 'faint-alert') {
            const p = (ev.payload && typeof ev.payload === 'object'
              ? ev.payload
              : {}) as Record<string, unknown>;
            onSoulLinkFaintReceived(
              String(p.pokemonName || 'Linked Partner'),
              String(p.routeName || 'Route'),
              ev.senderName
            );
          } else if (ev.type === 'party-update' && Array.isArray(ev.payload)) {
            onPartnerPartyReceived?.(ev.payload as LivePartyMon[]);
          } else if (ev.type === 'encounters-sync' && Array.isArray(ev.payload)) {
            onSoulLinkEncountersReceived?.(ev.payload as SoulLinkEncounter[]);
          }
        },
        onPortInput: (pkt: ControllerPortInputPacket) => {
          if (onPortInputReceived) {
            onPortInputReceived(pkt.port, pkt.keyIndex, pkt.pressed);
          } else if (pkt.port === 2) {
            onP2InputReceived(pkt.keyIndex, pkt.pressed);
          }
        },
        onPlayer2Input: (pkt) => {
          if (!onPortInputReceived) {
            onP2InputReceived(pkt.keyIndex, pkt.pressed);
          }
        },
        onConnectionStateChange: (state) => setConnectionNote(`P2P: ${state}`),
      }
    );

    const joined = await session.connect();
    if (!joined) {
      setConnectionNote('Relay connection failed. Check network.');
      return;
    }

    sessionRef.current = session;
    setActiveCode(cleanCode);
    setConnectionNote(`Connected to room ${cleanCode}.`);
    onPartyConnected(cleanCode, session);
  };

  useEffect(() => {
    if (initialPartyCode && !activeCode) {
      void connectToRoom(initialPartyCode);
    }
    return () => {
      void sessionRef.current?.destroy();
      sessionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Forward keyboard & physical gamepad inputs when the user claims P2-P4 on a teammate's screen
  useEffect(() => {
    if (assignedPort === null || !targetHostId) return;
    const keyMap: Record<string, number> = {
      ArrowUp: 4,
      ArrowDown: 5,
      ArrowLeft: 6,
      ArrowRight: 7,
      KeyZ: 0,
      KeyX: 8,
      KeyA: 1,
      KeyS: 9,
      KeyQ: 10,
      KeyE: 11,
      Enter: 3,
      ShiftRight: 2,
    };
    const send = (pressed: boolean) => (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const idx = keyMap[e.code];
      if (idx === undefined) return;
      e.preventDefault();
      sessionRef.current?.sendPortInput(assignedPort, targetHostId, idx, pressed);
    };
    const down = send(true);
    const up = send(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);

    // Physical Gamepad polling loop (only active while P2-P4 is claimed)
    const standardButtonToPortIdx: ReadonlyArray<readonly [number, number]> = [
      [0, 0], // B / Cross
      [1, 8], // A / Circle
      [2, 1], // Y / Square
      [3, 9], // X / Triangle
      [4, 10], // L1
      [5, 11], // R1
      [8, 2], // Select
      [9, 3], // Start
      [12, 4], // D-Pad Up
      [13, 5], // D-Pad Down
      [14, 6], // D-Pad Left
      [15, 7], // D-Pad Right
    ];
    const prevState = new Map<number, boolean>();
    let rafId = 0;

    const pollGamepads = () => {
      const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads.find((g): g is Gamepad => Boolean(g && g.connected));
      if (pad && sessionRef.current) {
        const current = new Map<number, boolean>();
        for (const [gpIdx, portIdx] of standardButtonToPortIdx) {
          if (pad.buttons[gpIdx]?.pressed) current.set(portIdx, true);
        }
        const axX = pad.axes[0] ?? 0;
        const axY = pad.axes[1] ?? 0;
        if (axY < -0.45) current.set(4, true);
        if (axY > 0.45) current.set(5, true);
        if (axX < -0.45) current.set(6, true);
        if (axX > 0.45) current.set(7, true);

        const allIndices = new Set([...prevState.keys(), ...current.keys()]);
        for (const idx of allIndices) {
          const was = prevState.get(idx) ?? false;
          const now = current.get(idx) ?? false;
          if (was !== now) {
            sessionRef.current.sendPortInput(assignedPort, targetHostId, idx, now);
          }
        }
        prevState.clear();
        for (const [k, v] of current.entries()) prevState.set(k, v);
      }
      rafId = window.requestAnimationFrame(pollGamepads);
    };
    rafId = window.requestAnimationFrame(pollGamepads);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [assignedPort, targetHostId]);

  const handleHostNewRoom = async () => {
    const generated = generatePartyCode();
    const sbUser = await getCurrentSupabaseUser();
    if (sbUser) {
      await createSupabasePartyRoom(sbUser, {
        code: generated,
        hostUsername: currentUser?.username || 'player',
        title: `${romTitle} Couch Play`,
        gameHash: romHash,
        gameTitle: romTitle,
        systemId,
        allowCrowdModifiers: allowCrowdInterference,
      }).catch(() => {});
    }
    await connectToRoom(generated);
  };

  const handleToggleStream = async () => {
    if (!sessionRef.current) return;
    if (streamingLive) {
      await sessionRef.current.stopBroadcast();
      setStreamingLive(false);
      setConnectionNote('Broadcast stopped.');
      return;
    }
    const stream = onAttachHostCanvasStream();
    if (!stream) {
      setConnectionNote('Wait for game canvas to boot before broadcasting.');
      return;
    }
    await sessionRef.current.startBroadcast(stream, romTitle);
    setStreamingLive(true);
    setConnectionNote('Broadcasting screen. Other members can still broadcast and watch opt-in.');
  };

  const handleJoinPort = async (port: ControllerPortNumber) => {
    if (!sessionRef.current) return;
    const selfId = sessionRef.current.selfPresence.userId;
    const remoteMembers = members.filter((m) => m.userId !== selfId);
    const explicitTarget =
      selectedHostId && remoteMembers.some((m) => m.userId === selectedHostId)
        ? selectedHostId
        : null;
    const target =
      explicitTarget ??
      remoteMembers.find((m) => m.isStreaming)?.userId ??
      remoteMembers[0]?.userId ??
      null;
    if (!target) {
      setConnectionNote('Need another player in the room to control their port.');
      return;
    }
    if (assignedPort === port && targetHostId === target) {
      await sessionRef.current.leaveControllerPort();
      setAssignedPort(null);
      setTargetHostId(null);
      return;
    }
    await sessionRef.current.joinControllerPort(port, target);
    setAssignedPort(port);
    setTargetHostId(target);
    const targetName = remoteMembers.find((m) => m.userId === target)?.displayName || 'Host';
    setConnectionNote(`Plugged into ${targetName}'s Port ${port}. Keyboard + Gamepad active.`);
  };

  const handleDisconnect = () => {
    void sessionRef.current?.destroy();
    sessionRef.current = null;
    setActiveCode(null);
    setStreamingLive(false);
    setAssignedPort(null);
    setTargetHostId(null);
    setWatchedIds(new Set());
    setMembers([]);
    setConnectionNote(null);
    onPartyDisconnected();
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizePlainText(chatDraft, 220);
    if (!clean || !sessionRef.current) return;
    void sessionRef.current.sendChat(clean);
    setChatDraft('');
  };

  const inviteUrl = activeCode
    ? `${window.location.origin}/party/${encodeURIComponent(activeCode)}`
    : '';
  const selfId = sessionRef.current?.selfPresence.userId;

  return (
    <div className="divide-y divide-[var(--border-hairline)] text-xs">
      <div className="py-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#F4F4F5] flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-[#F97316]" strokeWidth={1.5} />
            <span>Couch Play &amp; Multi-Stream</span>
          </span>
          {activeCode && (
            <span className="text-[11px] font-bold text-[#22C55E]">{activeCode}</span>
          )}
        </div>
        <p className="text-[11px] text-[#A1A1AA] leading-relaxed">
          Every player can broadcast simultaneously. Click Watch Stream on any member or join Port 2-4 independently.
        </p>

        {!activeCode ? (
          <div className="space-y-2">
            <TactileButton
              type="button"
              onClick={() => void handleHostNewRoom()}
              className="w-full py-2.5 px-3 rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Create Party Room</span>
            </TactileButton>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                maxLength={8}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter room code..."
                className="flex-1 px-2.5 py-2 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white uppercase"
              />
              <button
                type="button"
                onClick={() => void connectToRoom(codeInput)}
                className="px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[#22252E] hover:border-[#22C55E] text-white font-medium cursor-pointer tactile-press"
              >
                Join
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <TactileButton
                type="button"
                onClick={() => void handleToggleStream()}
                className={`flex-1 py-2 px-3 rounded-lg font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  streamingLive
                    ? 'bg-[#22C55E] text-[#08090B]'
                    : 'bg-[#F97316] hover:bg-[#FB923C] text-[#08090B]'
                }`}
              >
                <Radio className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{streamingLive ? 'Stop Broadcast' : 'Broadcast Screen'}</span>
              </TactileButton>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(inviteUrl).catch(() => {});
                  setCopiedInvite(true);
                  window.setTimeout(() => setCopiedInvite(false), 1800);
                }}
                title="Copy Party Invite Link"
                className="px-2.5 py-2 rounded-lg border border-[var(--border-hairline)] bg-[#101114] hover:border-[#F97316] text-neutral-200 cursor-pointer"
              >
                {copiedInvite ? (
                  <Check className="w-3.5 h-3.5 text-[#22C55E]" strokeWidth={1.5} />
                ) : (
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                )}
              </button>
            </div>
            <button
              type="button"
              onClick={handleDisconnect}
              className="w-full py-1.5 rounded-lg border border-[#EF4444]/35 text-[#FCA5A5] hover:bg-[#EF4444]/10 text-[11px] cursor-pointer"
            >
              Leave Party Room
            </button>
          </div>
        )}

        {connectionNote && (
          <div className="text-[11px] text-[#A1A1AA]">{connectionNote}</div>
        )}
      </div>

      {/* Controller Port Matrix (P1-P4) */}
      {activeCode && (
        <div className="py-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#F4F4F5]">
            <span className="flex items-center gap-1.5">
              <Gamepad2 className="w-3.5 h-3.5 text-[#F97316]" strokeWidth={1.5} />
              <span>Controller Ports</span>
            </span>
            <span className="text-[10px] text-[#71717A]">P1 LOCAL</span>
          </div>
          {members.filter((m) => m.userId !== selfId).length > 1 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-[#71717A] mr-1">Target screen:</span>
              {members
                .filter((m) => m.userId !== selfId)
                .map((m) => {
                  const chosen =
                    (selectedHostId ||
                      members.find((x) => x.userId !== selfId && x.isStreaming)?.userId ||
                      members.find((x) => x.userId !== selfId)?.userId) === m.userId;
                  return (
                    <button
                      key={m.userId}
                      type="button"
                      onClick={() => setSelectedHostId(m.userId)}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                        chosen
                          ? 'bg-[#22C55E] text-[#08090B] font-semibold'
                          : 'bg-[#181A20] border border-[var(--border-hairline)] text-[#A1A1AA]'
                      }`}
                    >
                      {m.displayName}
                      {m.isStreaming ? ' · Live' : ''}
                    </button>
                  );
                })}
            </div>
          )}
          <div className="grid grid-cols-3 gap-1.5">
            {([2, 3, 4] as const).map((portNum) => {
              const active = assignedPort === portNum;
              return (
                <button
                  key={portNum}
                  type="button"
                  onClick={() => void handleJoinPort(portNum)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold cursor-pointer tactile-press ${
                    active
                      ? 'bg-[#F97316] text-[#08090B]'
                      : 'border border-[var(--border-hairline)] bg-[#101114] text-[#F4F4F5] hover:bg-[#22252E]'
                  }`}
                >
                  {active ? `Leave P${portNum}` : `Join Port ${portNum}`}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Crowd Interference Toggle */}
      <div className="py-3 flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-[#F4F4F5] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#F97316]" strokeWidth={1.5} />
            <span>Crowd Interference</span>
          </div>
          <p className="text-[10px] text-[#71717A] mt-0.5">
            Allow spectators to trigger screen flip, DMG filter, or confetti.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={allowCrowdInterference}
          onClick={() => onToggleCrowdInterference(!allowCrowdInterference)}
          className={`px-3 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer ${
            allowCrowdInterference
              ? 'bg-[#22C55E] text-[#08090B]'
              : 'bg-[#22252E] text-[#A1A1AA]'
          }`}
        >
          {allowCrowdInterference ? 'ON' : 'OFF'}
        </button>
      </div>

      {activeCode && (
        <>
          <div className="py-3 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-[#F4F4F5]">
              <Users className="w-3.5 h-3.5 text-[#22C55E]" strokeWidth={1.5} />
              <span>In Room ({members.length})</span>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {members.map((m) => {
                const isSelf = m.userId === selfId;
                const isWatching = watchedIds.has(m.userId);
                return (
                  <div
                    key={m.userId}
                    className="py-2 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#F4F4F5] truncate flex items-center gap-1.5">
                        <span>{m.displayName}</span>
                        {m.isStreaming && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] shrink-0" />
                        )}
                        {m.controllerPort && (
                          <span className="px-1 py-0.5 rounded bg-[#F97316] text-[#08090B] text-[9px] font-bold">
                            P{m.controllerPort}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#71717A] truncate">
                        {m.streamTitle || `@${m.username}`}
                      </div>
                    </div>
                    {!isSelf && m.isStreaming && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isWatching) {
                            sessionRef.current?.stopWatchingStreamer(m.userId);
                          } else {
                            void sessionRef.current?.watchStreamer(m.userId);
                          }
                        }}
                        className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold cursor-pointer ${
                          isWatching
                            ? 'border border-[var(--border-hairline)] bg-[#22252E] text-white'
                            : 'bg-[#22C55E] text-[#08090B]'
                        }`}
                      >
                        {isWatching ? (
                          <>
                            <EyeOff className="w-3 h-3" strokeWidth={1.5} />
                            <span>Stop Watching</span>
                          </>
                        ) : (
                          <>
                            <Tv className="w-3 h-3" strokeWidth={1.5} />
                            <span>Watch Stream</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="py-3 space-y-2">
            <div className="font-semibold text-[#F4F4F5]">Party Chat</div>
            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
              {chat.length === 0 ? (
                <p className="text-[11px] text-[#71717A]">No messages yet.</p>
              ) : (
                chat.map((c) => (
                  <div key={c.id} className="text-[11px]">
                    <span className="font-semibold text-[#FB923C]">{c.displayName}: </span>
                    <span className="text-[#F4F4F5]">{c.body}</span>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleSendChat} className="flex items-center gap-1.5">
              <input
                type="text"
                maxLength={220}
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                placeholder="Message party..."
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#101114] border border-[var(--border-hairline)] text-white"
              />
              <button
                type="submit"
                aria-label="Send chat message"
                className="p-2 rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] cursor-pointer tactile-press"
              >
                <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
};
