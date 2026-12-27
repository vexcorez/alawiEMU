import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Cloud,
  CloudDownload,
  CloudUpload,
  FolderPlus,
  HardDriveUpload,
  Heart,
  LayoutGrid,
  Library,
  List as ListIcon,
  Loader2,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { formatByteSize, type PerformancePreset, type SaveSlotRecord } from '../lib/emulatorLogic';
import type { RomEntry } from '../lib/localDb';
import {
  DEFAULT_COMPANION_CONFIG,
  type CompletionStatus,
  type GameMetadataRecord,
  type UserCollection,
} from '../lib/platformTypes';
import { cleanNoIntroTitle, getLibretroThumbnailUrl } from '../lib/romSanitizer';
import { BIG_ROM_THRESHOLD_BYTES, USER_CLOUD_ROM_QUOTA_BYTES } from '../lib/cloudRomChunker';
import { formatDurationCompact } from '../lib/statsLogic';
import { CONSOLE_SYSTEMS, SYSTEM_LIST, VENDOR_ORDER, type ConsoleVendor, type SystemId } from '../lib/systems';
import { DinoSprite } from './DinoSprite';
import { BouncyCard, StaggerContainer, StaggerItem, TactileButton } from './MotionPrimitives';
import { AnimatedList, Magnet } from './reactbits';

type StatusFilter = 'all' | 'favorites' | CompletionStatus;
type SortKey = 'recent' | 'title' | 'playtime' | 'added';
type LibraryViewMode = 'shelf' | 'list' | 'grid';

const VENDOR_SHELL_DEFAULTS: Record<
  ConsoleVendor,
  { shellBg: string; labelAccent: string; formFactor: 'cart' | 'disc' | 'card' }
> = {
  Nintendo: { shellBg: '#2B303A', labelAccent: '#F97316', formFactor: 'cart' },
  Sega: { shellBg: '#1D1F26', labelAccent: '#5B9BD5', formFactor: 'cart' },
  Sony: { shellBg: '#1F2229', labelAccent: '#E2B64F', formFactor: 'disc' },
  Atari: { shellBg: '#27252B', labelAccent: '#F97316', formFactor: 'cart' },
  Arcade: { shellBg: '#23202A', labelAccent: '#EF4444', formFactor: 'card' },
  Computers: { shellBg: '#282C34', labelAccent: '#22C55E', formFactor: 'card' },
  'Handhelds & Classic': { shellBg: '#32363E', labelAccent: '#22C55E', formFactor: 'cart' },
  Fantasy: { shellBg: '#202632', labelAccent: '#22C55E', formFactor: 'card' },
};

function getShellStyle(systemId: SystemId) {
  const sys = CONSOLE_SYSTEMS[systemId];
  const base = VENDOR_SHELL_DEFAULTS[sys?.vendor || 'Nintendo'];
  if (systemId === 'psx' || systemId === 'psp' || systemId === 'segacd' || systemId === 'saturn' || systemId === '3do' || systemId === 'pcfx') {
    return { ...base, formFactor: 'disc' as const };
  }
  return base;
}

interface LibraryViewProps {
  roms: RomEntry[];
  cloudSyncedCount: number;
  syncingRomId: string | null;
  saves: SaveSlotRecord[];
  gameMetaMap: Record<string, GameMetadataRecord>;
  collections: UserCollection[];
  isSignedIn: boolean;
  loading: boolean;
  performancePreset?: PerformancePreset;
  activeSystem: 'all' | SystemId;
  searchQuery: string;
  onChangeSystem: (sys: 'all' | SystemId) => void;
  onChangeSearch: (q: string) => void;
  onCreateCollection: (name: string) => Promise<void>;
  onDeleteCollection: (collectionId: string) => Promise<void>;
  onLaunchRom: (rom: RomEntry) => void;
  onSyncRomToCloud: (rom: RomEntry) => void;
  onDownloadCloudRom: (rom: RomEntry) => void;
  onOpenGameDetail: (rom: RomEntry) => void;
  onRemoveRom: (rom: RomEntry, deleteSaves?: boolean) => void | Promise<void>;
  onTriggerRomUpload: () => void;
  onDropFiles: (files: FileList) => void;
  onOpenOnboarding?: () => void;
  onShelfModeUsed?: () => void;
}

const STATUS_LABEL: Record<CompletionStatus, string> = {
  playing: 'Playing',
  completed: 'Completed',
  backlog: 'Play Later',
  paused: 'Paused',
};

export const LibraryView: React.FC<LibraryViewProps> = ({
  roms,
  cloudSyncedCount,
  syncingRomId,
  saves,
  gameMetaMap,
  collections,
  isSignedIn,
  loading,
  performancePreset = 'balanced',
  activeSystem,
  searchQuery,
  onChangeSystem,
  onChangeSearch,
  onCreateCollection,
  onDeleteCollection,
  onLaunchRom,
  onSyncRomToCloud,
  onDownloadCloudRom,
  onOpenGameDetail,
  onRemoveRom,
  onTriggerRomUpload,
  onDropFiles,
  onOpenOnboarding,
  onShelfModeUsed,
}) => {
  const [dragging, setDragging] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>('recent');
  const [viewMode, setViewMode] = useState<LibraryViewMode>('shelf');
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});
  const [showNewCollection, setShowNewCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [deleteTargetRom, setDeleteTargetRom] = useState<RomEntry | null>(null);
  const [alsoDeleteSaves, setAlsoDeleteSaves] = useState(false);
  const [deletingRom, setDeletingRom] = useState(false);

  const handleSelectViewMode = (mode: LibraryViewMode) => {
    setViewMode(mode);
    if (mode === 'shelf') onShelfModeUsed?.();
  };

  const saveCountByHash = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of saves) {
      map.set(s.romHash, (map.get(s.romHash) ?? 0) + 1);
    }
    return map;
  }, [saves]);

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === selectedCollectionId) ?? null,
    [collections, selectedCollectionId]
  );

  const filteredRoms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = roms.filter((r) => {
      const meta = gameMetaMap[r.romHash];
      const displayTitle = meta?.customTitle || r.title;
      const matchSys = activeSystem === 'all' || r.systemId === activeSystem;
      const matchQuery =
        !q ||
        displayTitle.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.filename.toLowerCase().includes(q) ||
        CONSOLE_SYSTEMS[r.systemId].name.toLowerCase().includes(q);
      const matchCollection =
        !activeCollection || activeCollection.romHashes.includes(r.romHash);

      let matchStatus = true;
      if (statusFilter === 'favorites') {
        matchStatus = Boolean(meta?.favorite);
      } else if (statusFilter !== 'all') {
        const effStatus: CompletionStatus = meta?.status ?? 'playing';
        matchStatus = effStatus === statusFilter;
      }

      return matchSys && matchQuery && matchCollection && matchStatus;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      const metaA = gameMetaMap[a.romHash];
      const metaB = gameMetaMap[b.romHash];
      if (sortKey === 'title') {
        const titleA = (metaA?.customTitle || a.title).toLowerCase();
        const titleB = (metaB?.customTitle || b.title).toLowerCase();
        return titleA.localeCompare(titleB);
      }
      if (sortKey === 'playtime') {
        const ptA = Math.max(a.playTimeSeconds, metaA?.playTimeSeconds ?? 0);
        const ptB = Math.max(b.playTimeSeconds, metaB?.playTimeSeconds ?? 0);
        return ptB - ptA;
      }
      if (sortKey === 'added') {
        return Date.parse(b.addedAt) - Date.parse(a.addedAt);
      }
      return Date.parse(b.lastPlayedAt) - Date.parse(a.lastPlayedAt);
    });

    return sorted;
  }, [roms, gameMetaMap, activeSystem, searchQuery, activeCollection, statusFilter, sortKey]);

  const cloudRomsList = useMemo(
    () => roms.filter((r) => r.cloudSyncStatus === 'synced' || r.cloudSyncStatus === 'cloud-only'),
    [roms]
  );
  const cloudUsedBytes = useMemo(
    () => cloudRomsList.reduce((sum, r) => sum + (r.fileSizeBytes || 0), 0),
    [cloudRomsList]
  );
  const hasBigRom = useMemo(
    () => cloudRomsList.some((r) => (r.fileSizeBytes || 0) > BIG_ROM_THRESHOLD_BYTES),
    [cloudRomsList]
  );
  const isQuotaLocked = cloudUsedBytes >= USER_CLOUD_ROM_QUOTA_BYTES;
  const cloudQuotaPct = Math.min(
    100,
    Math.round((cloudUsedBytes / USER_CLOUD_ROM_QUOTA_BYTES) * 100)
  );

  const featuredRom =
    activeSystem === 'all' &&
    statusFilter === 'all' &&
    selectedCollectionId === 'all' &&
    sortKey === 'recent' &&
    !searchQuery.trim() &&
    filteredRoms.length > 0
      ? filteredRoms[0]
      : null;

  const listRoms = featuredRom ? filteredRoms.slice(1) : filteredRoms;

  const handleCreateCollectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCollectionName.trim()) return;
    setCreatingCollection(true);
    try {
      await onCreateCollection(newCollectionName.trim());
      setNewCollectionName('');
      setShowNewCollection(false);
    } finally {
      setCreatingCollection(false);
    }
  };

  return (
    <div
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files?.length) onDropFiles(e.dataTransfer.files);
      }}
    >
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-neutral-200 dark:border-white/10">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">My Library</h1>
          <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-400">
            <span className="tabular-nums">{roms.length}</span> cartridges
            {isSignedIn ? (
              <>
                {' '}
                (<span className="tabular-nums">{cloudSyncedCount}</span> in Cloud Vault)
              </>
            ) : null}{' '}
            · <span className="tabular-nums">{saves.length}</span> save slots ·{' '}
            <span className="tabular-nums">{collections.length}</span> collections
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative">
            <label htmlFor="rom-search" className="sr-only">
              Search cartridges
            </label>
            <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="rom-search"
              type="search"
              value={searchQuery}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder="Filter by title or console..."
              className="w-full sm:w-64 pl-10 pr-4 py-2 min-h-[44px] rounded-lg bg-white dark:bg-[#14161C] border border-neutral-300 dark:border-white/10 text-sm text-[#141518] dark:text-[#F4F4F5] placeholder:text-neutral-500 focus:border-[#F97316] focus:outline-none"
            />
          </div>

          <Magnet padding={50} magnetStrength={3.5} scale={1.02} disabled={performancePreset === 'low-end'}>
            <TactileButton
              type="button"
              onClick={onTriggerRomUpload}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <HardDriveUpload className="w-4 h-4" strokeWidth={1.5} />
              <span>{isSignedIn ? 'Insert ROM' : 'Sign Up to Play'}</span>
            </TactileButton>
          </Magnet>
        </div>
      </div>

      {/* Cloud Storage Quota Meter (250 MB base + 1 Big ROM overflow rule) */}
      {isSignedIn && (
        <div className="mt-5 rounded-xl border border-[var(--border-hairline)] bg-[#181A20] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <Cloud className={`w-4 h-4 shrink-0 ${isQuotaLocked ? 'text-[#F59E0B]' : 'text-[#22C55E]'}`} strokeWidth={1.5} />
            <div>
              <span className="font-semibold text-[#F4F4F5]">Cloud Storage</span>
              <span className="ml-2 text-[#A1A1AA] tabular-nums">
                {(cloudUsedBytes / (1024 * 1024)).toFixed(1)} / 250 MB ({cloudQuotaPct}%)
              </span>
              <span className="ml-2 text-[11px] text-[#71717A]">
                {isQuotaLocked
                  ? 'Over 250 MB with a large ROM. Delete it to add more games.'
                  : hasBigRom
                    ? '1 large ROM slot active.'
                    : 'Includes 1 large ROM slot (>200 MB).'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-full sm:w-44 h-2 rounded-full bg-[#101114] overflow-hidden border border-[var(--border-hairline)]">
              <div
                className={`h-full transition-all duration-300 ${
                  cloudQuotaPct >= 90 ? 'bg-[#EF4444]' : 'bg-[#F97316]'
                }`}
                style={{ width: `${cloudQuotaPct}%` }}
              />
            </div>
            <a
              href="/legal#storage-policy"
              className="text-[11px] text-[#71717A] hover:text-[#F97316] shrink-0 underline"
            >
              Rules
            </a>
          </div>
        </div>
      )}

      {/* Console System Filter Dropdown (All 42 Consoles) */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <label
            htmlFor="library-system-filter"
            className="text-xs font-semibold text-neutral-600 dark:text-neutral-400"
          >
            Console
          </label>
          <select
            id="library-system-filter"
            value={activeSystem}
            onChange={(e) => onChangeSystem(e.target.value as 'all' | SystemId)}
            className="px-3 py-2 min-h-[38px] rounded-lg bg-white dark:bg-[#14161C] border border-neutral-300 dark:border-white/10 text-xs font-medium text-[#141518] dark:text-[#F4F4F5] focus:border-[#F97316] focus:outline-none"
          >
            <option value="all">All {SYSTEM_LIST.length} Consoles</option>
            {VENDOR_ORDER.map((vendor) => {
              const group = SYSTEM_LIST.filter((s) => s.vendor === vendor);
              if (group.length === 0) return null;
              return (
                <optgroup key={vendor} label={vendor}>
                  {group.map((sys) => (
                    <option key={sys.id} value={sys.id}>
                      {sys.name} ({sys.shortName})
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
          {activeSystem !== 'all' && (
            <button
              type="button"
              onClick={() => onChangeSystem('all')}
              className="text-xs text-[#F97316] hover:underline cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Collections, Completion Status & Sort Controls */}
      <div className="mt-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-neutral-200 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'All Games' },
              { id: 'playing', label: 'Playing' },
              { id: 'completed', label: 'Completed' },
              { id: 'backlog', label: 'Play Later' },
              { id: 'favorites', label: 'Favorites' },
            ] as Array<{ id: StatusFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                statusFilter === f.id
                  ? 'border-[#F97316] bg-[#F97316]/10 text-[#F97316] dark:text-[#FB923C]'
                  : 'border-neutral-200 dark:border-white/10 text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}

          {isSignedIn && (
            <button
              type="button"
              onClick={() => setShowNewCollection((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg border border-dashed border-neutral-300 dark:border-[#3A3F4A] text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:border-[#F97316] cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#22C55E]" />
              <span>New Collection</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {/* View Toggle: Shelf / List / Grid */}
          <div
            role="group"
            aria-label="Library view mode"
            className="inline-flex items-center rounded-lg border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] p-0.5"
          >
            {(
              [
                { id: 'shelf', label: 'Shelf', Icon: Library },
                { id: 'list', label: 'List', Icon: ListIcon },
                { id: 'grid', label: 'Cards', Icon: LayoutGrid },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectViewMode(id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F97316] text-[#08090B]'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-3.5 h-3.5 text-neutral-500" />
            <label htmlFor="library-sort" className="text-neutral-500">
              Sort
            </label>
            <select
              id="library-sort"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-white dark:bg-[#14161C] border border-neutral-300 dark:border-white/10 text-xs text-[#141518] dark:text-[#F4F4F5] focus:border-[#F97316] focus:outline-none"
            >
              <option value="recent">Recently Played</option>
              <option value="title">Title (A to Z)</option>
              <option value="playtime">Most Played</option>
              <option value="added">Date Added</option>
            </select>
          </div>
        </div>
      </div>

      {/* Inline New Collection Creator */}
      {showNewCollection && isSignedIn && (
        <form
          onSubmit={handleCreateCollectionSubmit}
          className="mt-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
        >
          <input
            type="text"
            value={newCollectionName}
            onChange={(e) => setNewCollectionName(e.target.value)}
            placeholder="Collection name (e.g. JRPG Classics, Speedrun Picks)..."
            maxLength={48}
            className="flex-1 px-3 py-2 min-h-[40px] rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-sm focus:border-[#F97316] focus:outline-none"
          />
          <TactileButton
            type="submit"
            disabled={creatingCollection || !newCollectionName.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-[#08090B] text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{creatingCollection ? 'Creating...' : 'Create Collection'}</span>
          </TactileButton>
        </form>
      )}

      {/* Custom Collections Selector Strip */}
      {collections.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedCollectionId('all')}
            className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-medium border cursor-pointer ${
              selectedCollectionId === 'all'
                ? 'border-[#22C55E] bg-[#22C55E]/15 text-[#141518] dark:text-[#F4F4F5]'
                : 'border-neutral-200 dark:border-white/10 text-neutral-500'
            }`}
          >
            All Collections
          </button>
          {collections.map((col) => (
            <div
              key={col.id}
              className={`inline-flex items-center rounded-lg border ${
                selectedCollectionId === col.id
                  ? 'border-[#22C55E] bg-[#22C55E]/15'
                  : 'border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C]'
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedCollectionId(col.id)}
                className="px-3 py-1.5 min-h-[34px] text-xs font-medium cursor-pointer"
              >
                {col.name}{' '}
                <span className="text-[11px] text-neutral-500">
                  ({col.romHashes.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (selectedCollectionId === col.id) setSelectedCollectionId('all');
                  void onDeleteCollection(col.id);
                }}
                aria-label={`Delete collection ${col.name}`}
                className="px-2 min-h-[34px] text-neutral-400 hover:text-red-500 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {dragging && (
        <div className="mt-4 rounded-xl border-2 border-dashed border-[#F97316] bg-[#F97316]/10 p-6 text-center text-sm font-medium text-[#F97316] dark:text-[#FB923C]">
          Release to cache cartridge offline and sync to your private alawiEMU Cloud Vault
        </div>
      )}

      {/* Real Skeleton Loader State */}
      {loading ? (
        <div className="mt-8 space-y-6" aria-busy="true" aria-label="Loading cartridges">
          <div className="h-44 rounded-xl border border-[var(--border-hairline)] skeleton-shimmer" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-28 rounded-xl border border-[var(--border-hairline)] skeleton-shimmer"
              />
            ))}
          </div>
        </div>
      ) : filteredRoms.length === 0 ? (
        <div className="mt-10 bento-tile p-8 sm:p-12 flex flex-col md:flex-row items-center gap-8">
          <div className="w-36 h-36 rounded-2xl border border-neutral-200 dark:border-white/10 shrink-0 bg-neutral-100 dark:bg-[#101217] flex items-center justify-center">
            <DinoSprite
              config={DEFAULT_COMPANION_CONFIG}
              mood="idle"
              size={96}
              showBackground
            />
          </div>
          <div className="space-y-3 text-center md:text-left">
            <h2 className="font-display text-2xl font-bold">
              {roms.length === 0
                ? 'Your cartridge library is empty'
                : 'No cartridges match these filters'}
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-md leading-relaxed">
              {searchQuery.trim()
                ? `Nothing matched "${searchQuery}". Clear your search or import a new backup file from your device.`
                : roms.length === 0
                ? 'Import your own ROM backups (.nds, .gba, .iso, .sfc, .nes, .n64, .gb, .gbc, .md) to cache them offline and sync privately across all your devices with alawiEMU Cloud Sync.'
                : 'Reset your active console, status, or collection filters to view all cartridges.'}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-3">
              <TactileButton
                type="button"
                onClick={onTriggerRomUpload}
                className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-sm font-medium transition-colors cursor-pointer"
              >
                {isSignedIn ? 'Import ROM File' : 'Sign Up to Import ROM'}
              </TactileButton>
              {roms.length === 0 && onOpenOnboarding && (
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#22C55E] text-sm font-medium cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[#22C55E]" />
                  <span>Boot Homebrew Demo</span>
                </button>
              )}
              {(activeSystem !== 'all' ||
                searchQuery.trim() ||
                statusFilter !== 'all' ||
                selectedCollectionId !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeSystem('all');
                    onChangeSearch('');
                    setStatusFilter('all');
                    setSelectedCollectionId('all');
                  }}
                  className="px-4 py-2.5 min-h-[44px] rounded-lg border border-neutral-300 dark:border-white/10 text-sm font-medium hover:bg-neutral-100 dark:hover:bg-[#21242A] transition-colors cursor-pointer"
                >
                  Show All Cartridges
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-8 space-y-8">
          {/* Featured Resume Playing Spotlight */}
          {featuredRom && (() => {
            const meta = gameMetaMap[featuredRom.romHash];
            const displayTitle = meta?.customTitle || featuredRom.title;
            const totalSeconds = Math.max(
              featuredRom.playTimeSeconds,
              meta?.playTimeSeconds ?? 0
            );
            const featuredSyncing = syncingRomId === featuredRom.id;
            return (
              <section
                aria-label="Resume last played cartridge"
                className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center"
              >
                <div className="lg:col-span-8 flex items-start gap-5">
                  {meta?.customArtworkUrl && (
                    <img
                      src={meta.customArtworkUrl}
                      alt={`${displayTitle} cover`}
                      className="w-20 h-24 rounded-lg object-cover border border-neutral-200 dark:border-white/10 shrink-0 hidden sm:block"
                    />
                  )}
                  <div className="space-y-3 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                      <span>
                        Last Played · {CONSOLE_SYSTEMS[featuredRom.systemId].name} · {featuredRom.regionHint}
                        {meta?.status ? ` · ${STATUS_LABEL[meta.status]}` : ''}
                      </span>
                      <span>·</span>
                      {featuredRom.cloudSyncStatus === 'synced' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <Cloud className="w-3.5 h-3.5" />
                          Cloud Synced
                        </span>
                      ) : featuredRom.cloudSyncStatus === 'cloud-only' ? (
                        <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                          <CloudDownload className="w-3.5 h-3.5" />
                          In Cloud Vault
                        </span>
                      ) : (
                        <span className="text-neutral-500">Local Device Only</span>
                      )}
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight truncate">
                      {displayTitle}
                    </h2>
                    <div className="pt-1 flex flex-wrap items-center gap-4 text-xs text-neutral-500 tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        {formatDurationCompact(totalSeconds)}
                      </span>
                      <span>·</span>
                      <span>{saveCountByHash.get(featuredRom.romHash) ?? 0} save slots</span>
                      <span>·</span>
                      <span>{formatByteSize(featuredRom.fileSizeBytes)}</span>
                      {meta?.rating ? (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 text-amber-500">
                            <Star className="w-3.5 h-3.5 fill-current" />
                            {meta.rating}/5
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-4 flex flex-wrap lg:justify-end gap-2.5">
                  {isSignedIn && featuredRom.cloudSyncStatus === 'local' && (
                    <button
                      type="button"
                      disabled={featuredSyncing}
                      onClick={() => onSyncRomToCloud(featuredRom)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-3 min-h-[48px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#22C55E] text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      {featuredSyncing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CloudUpload className="w-3.5 h-3.5 text-[#22C55E]" />
                      )}
                      <span>{featuredSyncing ? 'Syncing...' : 'Sync to Cloud'}</span>
                    </button>
                  )}
                  {isSignedIn && featuredRom.cloudSyncStatus === 'cloud-only' && (
                    <button
                      type="button"
                      disabled={featuredSyncing}
                      onClick={() => onDownloadCloudRom(featuredRom)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-3 min-h-[48px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#22C55E] text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      {featuredSyncing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CloudDownload className="w-3.5 h-3.5 text-sky-400" />
                      )}
                      <span>{featuredSyncing ? 'Downloading...' : 'Cache Offline'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenGameDetail(featuredRom)}
                    className="px-4 py-3 min-h-[48px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#F97316] text-sm font-medium whitespace-nowrap cursor-pointer"
                  >
                    Game Details
                  </button>
                  <TactileButton
                    type="button"
                    onClick={() => onLaunchRom(featuredRom)}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[48px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {featuredRom.cloudSyncStatus === 'cloud-only' ? (
                      <>
                        <CloudDownload className="w-4 h-4" />
                        <span>Download &amp; Play</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        <span>Resume</span>
                      </>
                    )}
                  </TactileButton>
                </div>
              </section>
            );
          })()}

          {/* Game Collection: Clean Cover Shelf View */}
          {listRoms.length > 0 && viewMode === 'shelf' && (
            <section aria-label="Game shelf">
              <StaggerContainer className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
                {filteredRoms.map((rom) => {
                  const sys = CONSOLE_SYSTEMS[rom.systemId];
                  const meta = gameMetaMap[rom.romHash];
                  const displayTitle = meta?.customTitle || cleanNoIntroTitle(rom.title);
                  const totalSeconds = Math.max(rom.playTimeSeconds, meta?.playTimeSeconds ?? 0);
                  const shell = getShellStyle(rom.systemId);
                  const fallbackThumb = !failedThumbIds[rom.id]
                    ? getLibretroThumbnailUrl(rom.systemId, displayTitle, rom.regionHint)
                    : null;
                  const coverSrc = meta?.customArtworkUrl || fallbackThumb;
                  const isBusy = syncingRomId === rom.id;

                  return (
                    <StaggerItem key={rom.id}>
                    <article className="group flex flex-col gap-2.5">
                      <BouncyCard className="w-full">
                      <div
                        onClick={() => onLaunchRom(rom)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') onLaunchRom(rom);
                        }}
                        style={{ backgroundColor: shell.shellBg }}
                        className="relative w-full aspect-[3/4] rounded-xl border border-black/30 dark:border-white/10 shadow-md overflow-hidden cursor-pointer flex flex-col justify-between"
                      >
                        {coverSrc ? (
                          <img
                            src={coverSrc}
                            alt={`${displayTitle} cover`}
                            loading="lazy"
                            onError={() => {
                              if (!meta?.customArtworkUrl) {
                                setFailedThumbIds((prev) => ({ ...prev, [rom.id]: true }));
                              }
                            }}
                            className="absolute inset-0 w-full h-full object-cover"
                          />
                        ) : (
                          <div className="relative z-10 flex-1 p-4 flex flex-col items-center justify-center text-center gap-2">
                            <div
                              className="w-8 h-1 rounded-full"
                              style={{ backgroundColor: shell.labelAccent }}
                            />
                            <div className="font-display text-sm font-bold text-white line-clamp-3 leading-snug">
                              {displayTitle}
                            </div>
                          </div>
                        )}

                        <div className="relative z-10 p-2.5 flex items-center justify-between gap-2 bg-gradient-to-b from-black/70 via-black/30 to-transparent">
                          <span className="px-2 py-0.5 rounded bg-black/65 text-[10px] font-bold tracking-wider text-white uppercase">
                            {sys.shortName}
                          </span>
                          <span
                            title={
                              rom.cloudSyncStatus === 'synced'
                                ? 'Saved in Cloud'
                                : rom.cloudSyncStatus === 'cloud-only'
                                  ? 'In Cloud (click to download)'
                                  : 'Saved on this device'
                            }
                            className={`w-2.5 h-2.5 rounded-full border border-black/40 ${
                              rom.cloudSyncStatus === 'synced'
                                ? 'bg-[#22C55E]'
                                : rom.cloudSyncStatus === 'cloud-only'
                                  ? 'bg-sky-400'
                                  : 'bg-neutral-400'
                            }`}
                          />
                        </div>

                        <div className="relative z-10 p-2.5 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/35 to-transparent opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                          <span className="text-[11px] font-medium text-white/85 tabular-nums">
                            {formatDurationCompact(totalSeconds)}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F97316] text-[#08090B] text-[11px] font-bold">
                            <Play className="w-3 h-3 fill-current" />
                            <span>{rom.cloudSyncStatus === 'cloud-only' ? 'Get' : 'Play'}</span>
                          </span>
                        </div>
                      </div>
                      </BouncyCard>

                      <div className="flex items-start justify-between gap-2 px-0.5">
                        <button
                          type="button"
                          onClick={() => onOpenGameDetail(rom)}
                          className="text-xs font-semibold text-left text-[#141518] dark:text-[#F4F4F5] hover:text-[#F97316] line-clamp-1 cursor-pointer"
                        >
                          {displayTitle}
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          {isSignedIn && rom.cloudSyncStatus === 'local' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onSyncRomToCloud(rom)}
                              title="Back up game to Cloud"
                              className="text-[11px] text-[#22C55E] hover:underline cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? 'Syncing...' : 'Cloud'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenGameDetail(rom)}
                            className="text-[11px] text-neutral-500 hover:text-[#F97316] cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAlsoDeleteSaves(false);
                              setDeleteTargetRom(rom);
                            }}
                            aria-label={`Delete ${displayTitle}`}
                            title="Delete game"
                            className="p-1 rounded text-neutral-500 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                    </StaggerItem>
                  );
                })}
              </StaggerContainer>
            </section>
          )}

          {listRoms.length > 0 && viewMode === 'list' && (
            <section aria-label="Cartridge list">
              <AnimatedList
                items={filteredRoms.map((rom) => ({
                  id: rom.id,
                  title: gameMetaMap[rom.romHash]?.customTitle || cleanNoIntroTitle(rom.title),
                  rom,
                }))}
                width="100%"
                maxHeight={560}
                radius={12}
                gap={8}
                theme={
                  typeof document !== 'undefined' &&
                  !document.documentElement.classList.contains('dark')
                    ? 'light'
                    : 'dark'
                }
                accentColor="#F97316"
                animation={performancePreset === 'low-end' ? 'none' : 'slide'}
                onItemSelect={(entry) => {
                  const target = (entry as { rom: RomEntry }).rom;
                  if (target) onLaunchRom(target);
                }}
                renderItem={(entry) => {
                  const rom = (entry as { rom: RomEntry }).rom;
                  const sys = CONSOLE_SYSTEMS[rom.systemId];
                  const meta = gameMetaMap[rom.romHash];
                  const displayTitle = meta?.customTitle || cleanNoIntroTitle(rom.title);
                  const slotCount = saveCountByHash.get(rom.romHash) ?? 0;
                  const totalSeconds = Math.max(rom.playTimeSeconds, meta?.playTimeSeconds ?? 0);
                  return (
                    <div className="w-full py-1 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="text-[11px] font-bold text-[#F97316] w-12 shrink-0">
                          {sys.shortName}
                        </span>
                        <span className="font-medium text-sm truncate">{displayTitle}</span>
                        <span className="hidden md:inline text-xs text-neutral-500 shrink-0 tabular-nums">
                          {formatDurationCompact(totalSeconds)} · {slotCount} saves
                        </span>
                      </div>
                      <div
                        className="flex items-center gap-2 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenGameDetail(rom)}
                          className="px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#F97316] text-xs font-medium cursor-pointer"
                        >
                          Details
                        </button>
                        <TactileButton
                          type="button"
                          onClick={() => onLaunchRom(rom)}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] text-xs font-semibold cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Launch</span>
                        </TactileButton>
                        <button
                          type="button"
                          onClick={() => {
                            setAlsoDeleteSaves(false);
                            setDeleteTargetRom(rom);
                          }}
                          aria-label={`Delete ${displayTitle}`}
                          title="Delete game"
                          className="p-2 rounded-lg border border-neutral-300 dark:border-white/10 text-neutral-500 hover:border-red-500 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                }}
              />
            </section>
          )}

          {listRoms.length > 0 && viewMode === 'grid' && (
            <section aria-label="Cartridge collection">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {listRoms.map((rom) => {
                  const sys = CONSOLE_SYSTEMS[rom.systemId];
                  const meta = gameMetaMap[rom.romHash];
                  const displayTitle = meta?.customTitle || cleanNoIntroTitle(rom.title);
                  const slotCount = saveCountByHash.get(rom.romHash) ?? 0;
                  const totalSeconds = Math.max(
                    rom.playTimeSeconds,
                    meta?.playTimeSeconds ?? 0
                  );
                  const isBusy = syncingRomId === rom.id;

                  return (
                    <article
                      key={rom.id}
                      className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14161C] p-5 flex flex-col justify-between gap-4 hover:border-neutral-400 dark:hover:border-[#3E4450] transition-colors"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3.5 min-w-0">
                          {meta?.customArtworkUrl && (
                            <img
                              src={meta.customArtworkUrl}
                              alt={`${displayTitle} artwork`}
                              className="w-12 h-16 rounded-lg object-cover border border-neutral-200 dark:border-white/10 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                              <span>
                                {sys.shortName} · {rom.regionHint} · {formatByteSize(rom.fileSizeBytes)}
                              </span>
                              {meta?.favorite && (
                                <Heart className="w-3.5 h-3.5 text-[#F97316] fill-current shrink-0" />
                              )}
                            </div>
                            <h3 className="mt-1 font-display text-lg font-bold text-[#141518] dark:text-[#F4F4F5] truncate">
                              {displayTitle}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                              <span>{STATUS_LABEL[meta?.status ?? 'playing']}</span>
                              <span>·</span>
                              {rom.cloudSyncStatus === 'synced' ? (
                                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                                  <Cloud className="w-3 h-3" />
                                  Cloud Synced
                                </span>
                              ) : rom.cloudSyncStatus === 'cloud-only' ? (
                                <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                                  <CloudDownload className="w-3 h-3" />
                                  In Cloud Vault
                                </span>
                              ) : (
                                <span>Local Only</span>
                              )}
                              {meta?.rating ? (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-0.5 text-amber-500">
                                    <Star className="w-3 h-3 fill-current" />
                                    {meta.rating}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setAlsoDeleteSaves(false);
                            setDeleteTargetRom(rom);
                          }}
                          aria-label={`Delete ${displayTitle}`}
                          title="Delete game"
                          className="p-2 rounded-lg border border-neutral-300 dark:border-white/10 text-neutral-500 hover:border-red-500 hover:text-red-500 shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="pt-3 border-t border-neutral-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs text-neutral-500 tabular-nums">
                          {slotCount} {slotCount === 1 ? 'save' : 'saves'} · {formatDurationCompact(totalSeconds)}
                        </span>
                        <div className="flex items-center gap-2">
                          {isSignedIn && rom.cloudSyncStatus === 'local' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onSyncRomToCloud(rom)}
                              className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#22C55E] text-xs font-medium cursor-pointer disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CloudUpload className="w-3.5 h-3.5 text-[#22C55E]" />
                              )}
                              <span>{isBusy ? 'Syncing' : 'Sync'}</span>
                            </button>
                          )}
                          {isSignedIn && rom.cloudSyncStatus === 'cloud-only' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onDownloadCloudRom(rom)}
                              aria-label={`Download ${displayTitle} for offline play`}
                              className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-sky-500 text-xs font-medium cursor-pointer disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CloudDownload className="w-3.5 h-3.5 text-sky-400" />
                              )}
                              <span>{isBusy ? 'Caching' : 'Cache'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenGameDetail(rom)}
                            className="px-3 py-2 min-h-[38px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#F97316] text-xs font-medium cursor-pointer"
                          >
                            Details
                          </button>
                          <TactileButton
                            type="button"
                            onClick={() => onLaunchRom(rom)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-lg bg-[#141518] dark:bg-[#24272E] hover:bg-[#F97316] dark:hover:bg-[#F97316] text-[#08090B] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <span>{rom.cloudSyncStatus === 'cloud-only' ? 'Download & Play' : 'Launch'}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </TactileButton>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {deleteTargetRom && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Delete game confirmation"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#14161C] p-6 space-y-4 shadow-2xl">
            <h2 className="font-display text-lg font-bold text-white">
              Delete {gameMetaMap[deleteTargetRom.romHash]?.customTitle || cleanNoIntroTitle(deleteTargetRom.title)}?
            </h2>
            <p className="text-xs text-neutral-400">
              Deletes this ROM from your browser cache and Cloud Vault so you immediately free up storage space.
            </p>
            <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={alsoDeleteSaves}
                onChange={(e) => setAlsoDeleteSaves(e.target.checked)}
                className="accent-[#F97316]"
              />
              <span>Also delete all save slots for this game</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingRom}
                onClick={() => setDeleteTargetRom(null)}
                className="px-4 py-2 rounded-lg border border-white/10 text-xs font-medium text-neutral-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingRom}
                onClick={async () => {
                  setDeletingRom(true);
                  await onRemoveRom(deleteTargetRom, alsoDeleteSaves);
                  setDeletingRom(false);
                  setDeleteTargetRom(null);
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {deletingRom ? 'Deleting...' : 'Delete Game'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
