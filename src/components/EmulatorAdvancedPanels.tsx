import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Crosshair,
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

      ctx.strokeStyle = active ? '#7C9A7A' : '#4B5563';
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
      className="hidden lg:flex items-center gap-1.5 px-2 py-1 rounded-md border border-[#2B2F36] bg-[#0D0F12]"
    >
      <Activity className="w-3 h-3 text-[#7C9A7A] shrink-0" />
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
      <div className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#F4F4F5] flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5 text-[#D4441F]" />
            <span>HEAPU8 Live RAM X-Ray</span>
          </span>
          <span className="font-mono text-[10px] text-neutral-400">
            {heapLength > 0 ? `${Math.round(heapLength / 1024)} KB heap` : 'Standby'}
          </span>
        </div>
        <p className="text-[11px] text-neutral-400 leading-relaxed">
          Scan live emulator memory for HP, rupees, lives, or timers. Narrow down addresses, poke or freeze values live, and publish working Action Replay / GameShark codes.
        </p>
      </div>

      <div className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 space-y-3">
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
                  ? 'bg-[#D4441F] text-white'
                  : 'bg-[#111214] text-neutral-400 hover:text-white'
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
              className="w-full px-2.5 py-2 min-h-[36px] rounded-md bg-[#111214] border border-[#2B2F36] font-mono text-white"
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
              className="w-full px-2 py-2 min-h-[36px] rounded-md bg-[#111214] border border-[#2B2F36] font-mono text-white"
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
            className="flex-1 py-2 px-3 min-h-[38px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] disabled:opacity-50 text-white font-semibold cursor-pointer"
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
              className="px-2.5 py-2 min-h-[38px] rounded-lg border border-[#2B2F36] hover:border-neutral-400 text-neutral-300 cursor-pointer"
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
        <div className="rounded-lg border border-[#7C9A7A]/40 bg-[#141619] p-3 space-y-2">
          <div className="text-[11px] font-mono text-[#7C9A7A] flex items-center gap-1.5">
            <Lock className="w-3 h-3" />
            <span>Active Frozen Addresses ({frozenEntries.length})</span>
          </div>
          <div className="space-y-1.5">
            {frozenEntries.map((f) => (
              <div
                key={f.addr}
                className="flex items-center justify-between gap-2 text-[11px] font-mono bg-[#111214] px-2.5 py-1.5 rounded border border-[#24272E]"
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
        <div className="flex items-center justify-between text-[11px] font-mono text-neutral-400">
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
          className="w-full px-2.5 py-1.5 rounded-md bg-[#111214] border border-[#2B2F36] text-[11px] text-white"
        />

        {candidates.length === 0 ? (
          <div className="rounded-lg border border-[#24272E] bg-[#141619] p-4 text-center text-neutral-500">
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
                  className="rounded-lg border border-[#2B2F36] bg-[#141619] p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 font-mono">
                    <span className="text-[#FF7A52] font-semibold">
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
                      className="w-20 px-2 py-1 rounded bg-[#111214] border border-[#2B2F36] font-mono text-white"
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
                          ? 'bg-[#7C9A7A] text-[#111214]'
                          : 'border border-[#2B2F36] text-neutral-300'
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
                      className="ml-auto px-2 py-1 rounded bg-[#D4441F]/90 hover:bg-[#D4441F] text-white inline-flex items-center gap-1 cursor-pointer"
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
  onDismissFaintBanner: () => void;
  onBroadcastFaint: (monName: string, routeName: string) => void;
  onSoulLinkUpdated?: () => void;
}

export const SoulLinkPanel: React.FC<SoulLinkPanelProps> = ({
  romTitle,
  romHash,
  systemId,
  currentUser,
  liveParty,
  partnerParty,
  roomCode,
  faintBanner,
  onDismissFaintBanner,
  onBroadcastFaint,
  onSoulLinkUpdated,
}) => {
  const detected = useMemo(() => detectPokemonRom(romTitle, systemId), [romTitle, systemId]);
  const [linkCode, setLinkCode] = useState(roomCode || 'SOUL01');
  const [partnerName, setPartnerName] = useState('Partner');
  const [encounters, setEncounters] = useState<SoulLinkEncounter[]>([]);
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
    const remote = await fetchSupabaseSoulLink(cleanCode);
    if (remote) {
      setEncounters(remote.encounters);
      setSyncStatus(`Synced Soul Link ${cleanCode} (${remote.encounters.length} pairs).`);
    } else {
      setSyncStatus(`Ready to start Soul Link ${cleanCode}.`);
    }
  };

  useEffect(() => {
    if (roomCode) {
      setLinkCode(roomCode);
      void loadSoulLink(roomCode);
    }
  }, [roomCode]);

  const persistSession = async (nextEncounters: SoulLinkEncounter[]) => {
    const cleanCode = linkCode.trim().toUpperCase() || 'SOUL01';
    const sbUser = await getCurrentSupabaseUser();
    if (sbUser) {
      const res = await upsertSupabaseSoulLink(sbUser, {
        roomCode: cleanCode,
        romTitle,
        encounters: nextEncounters,
        status: 'active',
      });
      setSyncStatus(res.ok ? `Cloud synced (${cleanCode}).` : res.error || 'Saved locally.');
    } else {
      setSyncStatus('Saved locally (sign in for cloud sync).');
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
    <div className="space-y-4 text-xs">
      <div className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[#F4F4F5] flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5 text-[#D4441F]" />
            <span>Pokémon Soul Link HUD</span>
          </span>
          <span className="font-mono text-[10px] text-[#7C9A7A]">
            {detected.isPokemon ? detected.editionLabel : 'Manual Link Mode'}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          <input
            type="text"
            maxLength={10}
            value={linkCode}
            onChange={(e) => setLinkCode(e.target.value.toUpperCase())}
            placeholder="CODE"
            className="col-span-2 px-2 py-1.5 rounded bg-[#111214] border border-[#2B2F36] font-mono text-white uppercase"
          />
          <input
            type="text"
            maxLength={24}
            value={partnerName}
            onChange={(e) => setPartnerName(e.target.value)}
            placeholder="Partner"
            className="col-span-2 px-2 py-1.5 rounded bg-[#111214] border border-[#2B2F36] text-white"
          />
          <button
            type="button"
            onClick={() => void loadSoulLink(linkCode)}
            className="px-2 py-1.5 rounded bg-[#24272E] hover:bg-[#323741] text-white font-medium cursor-pointer"
          >
            Sync
          </button>
        </div>
        {syncStatus && <div className="text-[10px] font-mono text-neutral-400">{syncStatus}</div>}
      </div>

      {faintBanner && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/60 bg-red-500/15 p-3 text-red-200 flex items-start justify-between gap-2"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-red-300">SOUL LINK FAINT ALERT</div>
              <p className="text-[11px]">{faintBanner}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissFaintBanner}
            className="text-[10px] font-mono underline cursor-pointer shrink-0"
          >
            OK
          </button>
        </div>
      )}

      {analysis.duplicateTypes.length > 0 && (
        <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 space-y-1">
          <div className="font-semibold text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Primary Type Overlap Detected</span>
          </div>
          <div className="text-[11px] text-amber-200">
            Duplicate active primary types:{' '}
            <span className="font-mono font-bold">{analysis.duplicateTypes.join(', ')}</span>
          </div>
        </div>
      )}

      {/* Live HEAPU8 Dual-Party Strip */}
      <div className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 space-y-2">
        <div className="flex items-center justify-between text-[11px] font-mono text-neutral-400">
          <span>Your Live Party (RAM)</span>
          <span>{liveParty.length}/6</span>
        </div>
        {liveParty.length === 0 ? (
          <p className="text-[11px] text-neutral-500">
            Waiting for active Pokémon party struct in emulator RAM...
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {liveParty.map((m, idx) => {
              const pct = m.maxHp > 0 ? Math.max(0, Math.min(100, (m.hp / m.maxHp) * 100)) : 0;
              return (
                <div
                  key={`${m.speciesId}-${idx}`}
                  className="rounded border border-[#24272E] bg-[#111214] p-2 space-y-1"
                >
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="text-white font-semibold truncate">
                      {lookupSpeciesName(m.speciesId)}
                    </span>
                    <span className="text-neutral-400">Lv{m.level}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#24272E] overflow-hidden">
                    <div
                      className={`h-full ${
                        pct <= 20
                          ? 'bg-red-500'
                          : pct <= 50
                          ? 'bg-amber-400'
                          : 'bg-[#7C9A7A]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="text-[9px] font-mono text-neutral-500 tabular-nums">
                    HP {m.hp}/{m.maxHp}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {partnerParty.length > 0 && (
          <div className="pt-2 border-t border-[#24272E] space-y-1.5">
            <div className="text-[10px] font-mono text-[#FF7A52]">{partnerName}&apos;s Party</div>
            <div className="grid grid-cols-2 gap-1.5">
              {partnerParty.map((m, idx) => (
                <div
                  key={`p2-${m.speciesId}-${idx}`}
                  className="rounded border border-[#24272E] bg-[#111214] px-2 py-1 text-[10px] font-mono flex justify-between"
                >
                  <span className="truncate">{lookupSpeciesName(m.speciesId)}</span>
                  <span className="text-neutral-400">
                    {m.hp}/{m.maxHp}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Add Linked Route Catch */}
      <form onSubmit={handleAddPair} className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 space-y-2">
        <div className="font-semibold text-neutral-200">Link Route Encounter</div>
        <input
          type="text"
          value={routeInput}
          onChange={(e) => setRouteInput(e.target.value)}
          placeholder="Route / Area (e.g. Route 102)"
          className="w-full px-2.5 py-1.5 rounded bg-[#111214] border border-[#2B2F36] text-white"
        />
        <div className="grid grid-cols-2 gap-1.5">
          <input
            type="text"
            value={p1Catch}
            onChange={(e) => setP1Catch(e.target.value)}
            placeholder="Your Catch"
            className="px-2 py-1.5 rounded bg-[#111214] border border-[#2B2F36] text-white"
          />
          <select
            value={p1Type}
            onChange={(e) => setP1Type(e.target.value)}
            className="px-2 py-1.5 rounded bg-[#111214] border border-[#2B2F36] text-white"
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
            className="px-2 py-1.5 rounded bg-[#111214] border border-[#2B2F36] text-white"
          />
          <select
            value={p2Type}
            onChange={(e) => setP2Type(e.target.value)}
            className="px-2 py-1.5 rounded bg-[#111214] border border-[#2B2F36] text-white"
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
          className="w-full py-2 rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Linked Pair</span>
        </button>
      </form>

      {/* Encounter Table */}
      <div className="space-y-2">
        {encounters.map((enc) => (
          <div
            key={enc.id}
            className={`rounded-lg border p-2.5 space-y-1.5 ${
              enc.status === 'fainted'
                ? 'border-red-500/35 bg-red-950/20 opacity-75'
                : 'border-[#2B2F36] bg-[#141619]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white">{enc.routeName}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleToggleFainted(enc.id)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                    enc.status === 'alive'
                      ? 'bg-[#7C9A7A]/20 text-[#7C9A7A] border border-[#7C9A7A]/40'
                      : 'bg-red-500/20 text-red-300 border border-red-500/40'
                  }`}
                >
                  {enc.status === 'alive' ? 'ALIVE' : 'FAINTED'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteEncounter(enc.id)}
                  aria-label="Remove route"
                  className="text-neutral-500 hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="text-neutral-300 truncate">
                P1: {enc.hostSpecies} <span className="text-neutral-500">({enc.hostPrimaryType})</span>
              </div>
              <div className="text-neutral-300 truncate">
                P2: {enc.partnerSpecies} <span className="text-neutral-500">({enc.partnerPrimaryType})</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {encounters.length > 0 && (
        <button
          type="button"
          disabled={sharingRecap}
          onClick={() => void handleShareRecap()}
          className="w-full py-2 px-3 rounded-lg border border-[#2B2F36] hover:border-[#7C9A7A] text-neutral-200 font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Share2 className="w-3.5 h-3.5 text-[#7C9A7A]" />
          <span>{sharingRecap ? 'Publishing...' : 'Share Run Recap to Community'}</span>
        </button>
      )}
    </div>
  );
};

/* ============================================================================
 * 4. WebRTC P2P Party Co-Op & Watch Party Drawer Panel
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
  onCrowdModifierReceived: (kind: CrowdModifierType, senderName: string) => void;
  onSoulLinkFaintReceived: (monName: string, routeName: string, senderName: string) => void;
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
  onCrowdModifierReceived,
  onSoulLinkFaintReceived,
  onPartyConnected,
  onPartyDisconnected,
}) => {
  const [codeInput, setCodeInput] = useState(initialPartyCode || '');
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [members, setMembers] = useState<PartyMemberPresence[]>([]);
  const [chat, setChat] = useState<PartyChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [connectionNote, setConnectionNote] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [streamingLive, setStreamingLive] = useState(false);
  const sessionRef = useRef<PartyRealtimeSession | null>(null);

  const connectToRoom = async (roomCode: string, asHost: boolean) => {
    const cleanCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!cleanCode) return;

    await sessionRef.current?.destroy().catch(() => {});

    const userId = currentUser?.id || `guest-${Math.random().toString(36).slice(2, 8)}`;
    const username = currentUser?.username || 'guest';
    const displayName = currentUser?.displayName || 'Guest Archivist';

    const session = new PartyRealtimeSession(
      cleanCode,
      {
        userId,
        username,
        displayName,
        role: asHost ? 'host' : 'player2',
        nowPlayingTitle: romTitle,
        nowPlayingSystem: systemId,
        companion: companionConfig,
        joinedAt: new Date().toISOString(),
      },
      {
        onPresenceChange: (list) => setMembers(list),
        onChatMessage: (msg) => setChat((prev) => [...prev.slice(-40), msg]),
        onCrowdModifier: (mod) => onCrowdModifierReceived(mod.type, mod.senderName),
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
          }
        },
        onPlayer2Input: (pkt) => onP2InputReceived(pkt.keyIndex, pkt.pressed),
        onConnectionStateChange: (state) => setConnectionNote(`P2P Link: ${state}`),
      }
    );

    const joined = await session.connect();
    if (!joined) {
      setConnectionNote('Could not connect to live relay. Check network connection.');
      return;
    }

    sessionRef.current = session;
    setActiveCode(cleanCode);
    setConnectionNote(asHost ? 'Hosting room — start 60fps Canvas Stream for Couch Co-Op.' : `Joined room ${cleanCode}.`);
    onPartyConnected(cleanCode, session);
  };

  useEffect(() => {
    if (initialPartyCode && !activeCode) {
      void connectToRoom(initialPartyCode, true);
    }
    return () => {
      void sessionRef.current?.destroy();
      sessionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleHostNewRoom = async () => {
    const generated = generatePartyCode();
    const sbUser = await getCurrentSupabaseUser();
    if (sbUser) {
      await createSupabasePartyRoom(sbUser, {
        code: generated,
        hostUsername: currentUser?.username || 'player',
        title: `${romTitle} Couch Co-Op`,
        gameHash: romHash,
        gameTitle: romTitle,
        systemId,
        allowCrowdModifiers: allowCrowdInterference,
      }).catch(() => {});
    }
    await connectToRoom(generated, true);
  };

  const handleToggleStream = () => {
    if (!sessionRef.current) return;
    if (streamingLive) {
      sessionRef.current.setHostStream(null);
      setStreamingLive(false);
      setConnectionNote('Stream paused.');
      return;
    }
    const stream = onAttachHostCanvasStream();
    if (!stream) {
      setConnectionNote('Wait for game video canvas to finish booting before streaming.');
      return;
    }
    sessionRef.current.setHostStream(stream);
    setStreamingLive(true);
    setConnectionNote('Streaming 60fps canvas + P2 controller channel via WebRTC P2P!');
  };

  const handleDisconnect = () => {
    void sessionRef.current?.destroy();
    sessionRef.current = null;
    setActiveCode(null);
    setStreamingLive(false);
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

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#F4F4F5] flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-[#D4441F]" />
            <span>WebRTC Couch Co-Op &amp; Watch Party</span>
          </span>
          {activeCode && (
            <span className="font-mono text-[11px] font-bold text-[#7C9A7A]">{activeCode}</span>
          )}
        </div>
        <p className="text-[11px] text-neutral-400 leading-relaxed">
          Stream your live game canvas peer-to-peer at 60fps and let Player 2 join with keyboard/gamepad over RTCDataChannel.
        </p>

        {!activeCode ? (
          <div className="space-y-2">
            <TactileButton
              type="button"
              onClick={() => void handleHostNewRoom()}
              className="w-full py-2.5 px-3 rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Create 6-Char Party Room</span>
            </TactileButton>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                maxLength={8}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter room code..."
                className="flex-1 px-2.5 py-2 rounded-lg bg-[#111214] border border-[#2B2F36] font-mono text-white uppercase"
              />
              <button
                type="button"
                onClick={() => void connectToRoom(codeInput, true)}
                className="px-3 py-2 rounded-lg border border-[#2B2F36] hover:border-[#7C9A7A] text-white font-medium cursor-pointer"
              >
                Attach
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <TactileButton
                type="button"
                onClick={handleToggleStream}
                className={`flex-1 py-2 px-3 rounded-lg font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  streamingLive
                    ? 'bg-[#7C9A7A] text-[#111214]'
                    : 'bg-[#D4441F] hover:bg-[#BE3A18] text-white'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                <span>{streamingLive ? 'Streaming Live (Stop)' : 'Start 60fps P2P Stream'}</span>
              </TactileButton>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(inviteUrl).catch(() => {});
                  setCopiedInvite(true);
                  window.setTimeout(() => setCopiedInvite(false), 1800);
                }}
                title="Copy Party Room Invite Link"
                className="px-2.5 py-2 rounded-lg border border-[#2B2F36] hover:border-white text-neutral-200 cursor-pointer"
              >
                {copiedInvite ? <Check className="w-3.5 h-3.5 text-[#7C9A7A]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <button
              type="button"
              onClick={handleDisconnect}
              className="w-full py-1.5 rounded-lg border border-red-500/35 text-red-300 hover:bg-red-500/10 text-[11px] cursor-pointer"
            >
              Leave Party Room
            </button>
          </div>
        )}

        {connectionNote && (
          <div className="text-[11px] font-mono text-neutral-400">{connectionNote}</div>
        )}
      </div>

      {/* Crowd Interference Toggle */}
      <div className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-neutral-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#FF7A52]" />
            <span>Allow Crowd Interference</span>
          </div>
          <p className="text-[10px] text-neutral-400 mt-0.5">
            Let spectators trigger rate-limited screen flip, DMG filter, or confetti bursts.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={allowCrowdInterference}
          onClick={() => onToggleCrowdInterference(!allowCrowdInterference)}
          className={`px-3 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer ${
            allowCrowdInterference
              ? 'bg-[#7C9A7A] text-[#111214]'
              : 'bg-[#24272E] text-neutral-400'
          }`}
        >
          {allowCrowdInterference ? 'ON' : 'OFF'}
        </button>
      </div>

      {activeCode && (
        <>
          <div className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-neutral-200">
              <Users className="w-3.5 h-3.5 text-[#7C9A7A]" />
              <span>In Room ({members.length})</span>
            </div>
            <ul className="space-y-1">
              {members.map((m) => (
                <li
                  key={m.userId}
                  className="flex items-center justify-between text-[11px] font-mono text-neutral-300"
                >
                  <span className="truncate">
                    {m.displayName} (@{m.username})
                  </span>
                  <span className="text-neutral-500 uppercase">{m.role}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-[#2B2F36] bg-[#141619] p-3 space-y-2">
            <div className="font-semibold text-neutral-200">Party Chat</div>
            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
              {chat.length === 0 ? (
                <p className="text-[11px] text-neutral-500">No messages yet.</p>
              ) : (
                chat.map((c) => (
                  <div key={c.id} className="text-[11px]">
                    <span className="font-semibold text-[#FF7A52]">{c.displayName}: </span>
                    <span className="text-neutral-200">{c.body}</span>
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
                placeholder="Say hi..."
                className="flex-1 px-2.5 py-1.5 rounded bg-[#111214] border border-[#2B2F36] text-white"
              />
              <button
                type="submit"
                aria-label="Send chat message"
                className="p-2 rounded bg-[#D4441F] text-white cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
};
