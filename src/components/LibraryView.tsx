import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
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
import { formatByteSize, type SaveSlotRecord } from '../lib/emulatorLogic';
import type { RomEntry } from '../lib/localDb';
import type {
  CompletionStatus,
  GameMetadataRecord,
  UserCollection,
} from '../lib/platformTypes';
import { cleanNoIntroTitle, getLibretroThumbnailUrl } from '../lib/romSanitizer';
import { formatDurationCompact } from '../lib/statsLogic';
import { CONSOLE_SYSTEMS, type SystemId } from '../lib/systems';
import { MascotImage } from './MascotImage';
import { SPRING_TACTILE, TactileButton } from './MotionPrimitives';

const EMPTY_MASCOT_SRC = '/src/assets/images/mascot_dino_empty_1795895129025.jpg';

const FILTER_SYSTEMS: Array<{ id: 'all' | SystemId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'nds', label: 'DS' },
  { id: 'gba', label: 'GBA' },
  { id: 'psp', label: 'PSP' },
  { id: 'snes', label: 'SNES' },
  { id: 'nes', label: 'NES' },
  { id: 'n64', label: 'N64' },
  { id: 'psx', label: 'PS1' },
  { id: 'gbc', label: 'GBC' },
  { id: 'gb', label: 'GB' },
  { id: 'md', label: 'Genesis' },
  { id: '3ds', label: '3DS' },
];

type StatusFilter = 'all' | 'favorites' | CompletionStatus;
type SortKey = 'recent' | 'title' | 'playtime' | 'added';
type LibraryViewMode = 'grid' | 'list' | 'shelf';

const SHELL_STYLE_BY_SYSTEM: Record<
  SystemId,
  { shellBg: string; ridgeColor: string; labelAccent: string; formFactor: 'cart' | 'disc' | 'card' }
> = {
  gb: { shellBg: '#4E544C', ridgeColor: '#363B34', labelAccent: '#7C9A7A', formFactor: 'cart' },
  gbc: { shellBg: '#3E4658', ridgeColor: '#2A303E', labelAccent: '#5B9BD5', formFactor: 'cart' },
  gba: { shellBg: '#2F333C', ridgeColor: '#1E2128', labelAccent: '#D4441F', formFactor: 'cart' },
  nds: { shellBg: '#252830', ridgeColor: '#181A20', labelAccent: '#E2B64F', formFactor: 'card' },
  '3ds': { shellBg: '#2C3038', ridgeColor: '#1B1D23', labelAccent: '#D4441F', formFactor: 'card' },
  nes: { shellBg: '#5A5D63', ridgeColor: '#3E4045', labelAccent: '#D4441F', formFactor: 'cart' },
  snes: { shellBg: '#50525C', ridgeColor: '#373942', labelAccent: '#8F84B8', formFactor: 'cart' },
  n64: { shellBg: '#3D414A', ridgeColor: '#272A31', labelAccent: '#7C9A7A', formFactor: 'cart' },
  md: { shellBg: '#1D1F24', ridgeColor: '#111216', labelAccent: '#D4441F', formFactor: 'cart' },
  psx: { shellBg: '#1F2229', ridgeColor: '#13151A', labelAccent: '#E2B64F', formFactor: 'disc' },
  psp: { shellBg: '#23262E', ridgeColor: '#15171D', labelAccent: '#5B9BD5', formFactor: 'disc' },
};

interface LibraryViewProps {
  roms: RomEntry[];
  cloudSyncedCount: number;
  syncingRomId: string | null;
  saves: SaveSlotRecord[];
  gameMetaMap: Record<string, GameMetadataRecord>;
  collections: UserCollection[];
  isSignedIn: boolean;
  loading: boolean;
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
  onRemoveRom: (rom: RomEntry) => void;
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
  const [viewMode, setViewMode] = useState<LibraryViewMode>('grid');
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});
  const [showNewCollection, setShowNewCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [creatingCollection, setCreatingCollection] = useState(false);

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
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-neutral-200 dark:border-[#24272E]">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">My Library</h1>
          <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-400">
            <span className="font-mono tabular-nums">{roms.length}</span> cartridges
            {isSignedIn ? (
              <>
                {' '}
                (<span className="font-mono tabular-nums">{cloudSyncedCount}</span> in Cloud Vault)
              </>
            ) : null}{' '}
            · <span className="font-mono tabular-nums">{saves.length}</span> save slots ·{' '}
            <span className="font-mono tabular-nums">{collections.length}</span> collections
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
              className="w-full sm:w-64 pl-10 pr-4 py-2 min-h-[44px] rounded-lg bg-white dark:bg-[#191B1F] border border-neutral-300 dark:border-[#2B2F36] text-sm text-[#141518] dark:text-[#F4F4F5] placeholder:text-neutral-500 focus:border-[#D4441F] focus:outline-none"
            />
          </div>

          <TactileButton
            type="button"
            onClick={onTriggerRomUpload}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] hover:border-[#D4441F] text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HardDriveUpload className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52]" />
            <span>{isSignedIn ? 'Import ROM' : 'Sign Up to Play'}</span>
          </TactileButton>
        </div>
      </div>

      {/* Console System Filter Tabs */}
      <div
        role="tablist"
        aria-label="Filter library by console system"
        className="mt-6 flex items-center gap-1.5 overflow-x-auto pb-2"
      >
        {FILTER_SYSTEMS.map((tab) => {
          const active = activeSystem === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeSystem(tab.id)}
              className={`relative px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'text-white'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white hover:bg-neutral-200/60 dark:hover:bg-[#191B1F]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="library-filter-pill"
                  transition={SPRING_TACTILE}
                  className="absolute inset-0 rounded-lg bg-[#D4441F]"
                />
              )}
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Collections, Completion Status & Sort Controls */}
      <div className="mt-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-neutral-200 dark:border-[#24272E]">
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
                  ? 'border-[#D4441F] bg-[#D4441F]/10 text-[#D4441F] dark:text-[#FF7A52]'
                  : 'border-neutral-200 dark:border-[#2B2F36] text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}

          {isSignedIn && (
            <button
              type="button"
              onClick={() => setShowNewCollection((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg border border-dashed border-neutral-300 dark:border-[#3A3F4A] text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:border-[#D4441F] cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#7C9A7A]" />
              <span>New Collection</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {/* View Toggle: Grid / List / Retro Shelf */}
          <div
            role="group"
            aria-label="Library view mode"
            className="inline-flex items-center rounded-lg border border-neutral-300 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-0.5"
          >
            {(
              [
                { id: 'grid', label: 'Grid', Icon: LayoutGrid },
                { id: 'list', label: 'List', Icon: ListIcon },
                { id: 'shelf', label: 'Shelf', Icon: Library },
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
                      ? 'bg-[#D4441F] text-white'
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
              className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-white dark:bg-[#191B1F] border border-neutral-300 dark:border-[#2B2F36] text-xs text-[#141518] dark:text-[#F4F4F5] focus:border-[#D4441F] focus:outline-none"
            >
              <option value="recent">Recently Played</option>
              <option value="title">Title (A–Z)</option>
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
          className="mt-4 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
        >
          <input
            type="text"
            value={newCollectionName}
            onChange={(e) => setNewCollectionName(e.target.value)}
            placeholder="Collection name (e.g. JRPG Classics, Speedrun Picks)..."
            maxLength={48}
            className="flex-1 px-3 py-2 min-h-[40px] rounded-lg bg-neutral-50 dark:bg-[#111214] border border-neutral-300 dark:border-[#2B2F36] text-sm focus:border-[#D4441F] focus:outline-none"
          />
          <TactileButton
            type="submit"
            disabled={creatingCollection || !newCollectionName.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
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
                ? 'border-[#7C9A7A] bg-[#7C9A7A]/15 text-[#141518] dark:text-[#F4F4F5]'
                : 'border-neutral-200 dark:border-[#2B2F36] text-neutral-500'
            }`}
          >
            All Collections
          </button>
          {collections.map((col) => (
            <div
              key={col.id}
              className={`inline-flex items-center rounded-lg border ${
                selectedCollectionId === col.id
                  ? 'border-[#7C9A7A] bg-[#7C9A7A]/15'
                  : 'border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F]'
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedCollectionId(col.id)}
                className="px-3 py-1.5 min-h-[34px] text-xs font-medium cursor-pointer"
              >
                {col.name}{' '}
                <span className="font-mono text-[11px] text-neutral-500">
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
        <div className="mt-4 rounded-xl border-2 border-dashed border-[#D4441F] bg-[#D4441F]/10 p-6 text-center text-sm font-medium text-[#D4441F] dark:text-[#FF7A52]">
          Release to cache cartridge offline and sync to your private alawiEMU Cloud Vault
        </div>
      )}

      {/* Real Skeleton Loader State */}
      {loading ? (
        <div className="mt-8 space-y-6" aria-busy="true" aria-label="Loading cartridges">
          <div className="h-44 rounded-xl bg-neutral-200 dark:bg-[#191B1F] border border-neutral-300 dark:border-[#24272E] animate-pulse" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-28 rounded-xl bg-neutral-200 dark:bg-[#191B1F] border border-neutral-300 dark:border-[#24272E] animate-pulse"
              />
            ))}
          </div>
        </div>
      ) : filteredRoms.length === 0 ? (
        <div className="mt-10 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-8 sm:p-12 flex flex-col md:flex-row items-center gap-8">
          <div className="w-44 h-44 rounded-xl overflow-hidden border border-neutral-200 dark:border-[#2B2F36] shrink-0 bg-[#141619]">
            <MascotImage
              src={EMPTY_MASCOT_SRC}
              alt="alawiEMU plush dinosaur holding a neat stack of retro cartridges"
              aspectClass="aspect-square"
              className="w-full h-full object-cover"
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
                className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-medium transition-colors cursor-pointer"
              >
                {isSignedIn ? 'Import ROM File' : 'Sign Up to Import ROM'}
              </TactileButton>
              {roms.length === 0 && onOpenOnboarding && (
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#7C9A7A] text-sm font-medium cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[#7C9A7A]" />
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
                  className="px-4 py-2.5 min-h-[44px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] text-sm font-medium hover:bg-neutral-100 dark:hover:bg-[#21242A] transition-colors cursor-pointer"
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
                className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center"
              >
                <div className="lg:col-span-8 flex items-start gap-5">
                  {meta?.customArtworkUrl && (
                    <img
                      src={meta.customArtworkUrl}
                      alt={`${displayTitle} cover`}
                      className="w-20 h-24 rounded-lg object-cover border border-neutral-200 dark:border-[#2B2F36] shrink-0 hidden sm:block"
                    />
                  )}
                  <div className="space-y-3 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-neutral-500 dark:text-neutral-400">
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
                    <div className="pt-1 flex flex-wrap items-center gap-4 text-xs font-mono text-neutral-500 tabular-nums">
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
                      className="inline-flex items-center gap-1.5 px-3.5 py-3 min-h-[48px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#7C9A7A] text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      {featuredSyncing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CloudUpload className="w-3.5 h-3.5 text-[#7C9A7A]" />
                      )}
                      <span>{featuredSyncing ? 'Syncing...' : 'Sync to Cloud'}</span>
                    </button>
                  )}
                  {isSignedIn && featuredRom.cloudSyncStatus === 'cloud-only' && (
                    <button
                      type="button"
                      disabled={featuredSyncing}
                      onClick={() => onDownloadCloudRom(featuredRom)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-3 min-h-[48px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#7C9A7A] text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60"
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
                    className="px-4 py-3 min-h-[48px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#D4441F] text-sm font-medium whitespace-nowrap cursor-pointer"
                  >
                    Game Details
                  </button>
                  <TactileButton
                    type="button"
                    onClick={() => onLaunchRom(featuredRom)}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[48px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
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

          {/* Cartridge Collection: Retro Shelf / List / Grid */}
          {listRoms.length > 0 && viewMode === 'shelf' && (
            <section aria-label="Retro cartridge shelf" className="space-y-6">
              <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-neutral-100/70 dark:bg-[#141619] p-6">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
                  {filteredRoms.map((rom) => {
                    const sys = CONSOLE_SYSTEMS[rom.systemId];
                    const meta = gameMetaMap[rom.romHash];
                    const displayTitle = meta?.customTitle || cleanNoIntroTitle(rom.title);
                    const totalSeconds = Math.max(rom.playTimeSeconds, meta?.playTimeSeconds ?? 0);
                    const playHours = totalSeconds / 3600;
                    const wearOpacity = Math.min(0.28, playHours * 0.015);
                    const shell = SHELL_STYLE_BY_SYSTEM[rom.systemId] || SHELL_STYLE_BY_SYSTEM.gba;
                    const fallbackThumb = !failedThumbIds[rom.id]
                      ? getLibretroThumbnailUrl(rom.systemId, displayTitle, rom.regionHint)
                      : null;
                    const coverSrc = meta?.customArtworkUrl || fallbackThumb;

                    return (
                      <article
                        key={rom.id}
                        className="group flex flex-col items-center"
                      >
                        {/* Tactile Hardware Cartridge / Jewel Case Shell */}
                        <div
                          onClick={() => onLaunchRom(rom)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') onLaunchRom(rom);
                          }}
                          style={{ backgroundColor: shell.shellBg }}
                          className={`relative w-full ${
                            shell.formFactor === 'disc' ? 'aspect-square' : 'aspect-[4/5]'
                          } rounded-xl p-2.5 shadow-lg border border-black/35 cursor-pointer transition-transform duration-200 group-hover:-translate-y-1.5 flex flex-col justify-between overflow-hidden`}
                        >
                          {/* Molded Hardware Grip Ridges */}
                          <div className="flex items-center justify-between gap-2 pb-1.5">
                            <div className="flex flex-col gap-0.5 w-10">
                              <span className="h-0.5 rounded-full" style={{ backgroundColor: shell.ridgeColor }} />
                              <span className="h-0.5 rounded-full" style={{ backgroundColor: shell.ridgeColor }} />
                              <span className="h-0.5 rounded-full" style={{ backgroundColor: shell.ridgeColor }} />
                            </div>
                            <span className="font-mono text-[10px] font-bold tracking-wider text-white/85 uppercase">
                              {sys.shortName}
                            </span>
                            <span
                              title={
                                rom.cloudSyncStatus === 'synced'
                                  ? 'Cloud Synced'
                                  : rom.cloudSyncStatus === 'cloud-only'
                                    ? 'In Cloud Vault'
                                    : 'Local Only'
                              }
                              className={`w-2 h-2 rounded-full ${
                                rom.cloudSyncStatus === 'synced'
                                  ? 'bg-emerald-400'
                                  : rom.cloudSyncStatus === 'cloud-only'
                                    ? 'bg-sky-400'
                                    : 'bg-neutral-400'
                              }`}
                            />
                          </div>

                          {/* Recessed Sticker Label / Cover Art */}
                          <div className="relative flex-1 rounded-md overflow-hidden bg-[#111214] border border-black/50 flex items-center justify-center">
                            {coverSrc ? (
                              <img
                                src={coverSrc}
                                alt={`${displayTitle} cartridge label`}
                                loading="lazy"
                                onError={() => {
                                  if (!meta?.customArtworkUrl) {
                                    setFailedThumbIds((prev) => ({ ...prev, [rom.id]: true }));
                                  }
                                }}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="p-3 text-center space-y-1.5">
                                <div
                                  className="w-8 h-1 mx-auto rounded-full"
                                  style={{ backgroundColor: shell.labelAccent }}
                                />
                                <div className="font-display text-xs font-bold text-white line-clamp-3 leading-snug">
                                  {displayTitle}
                                </div>
                                <div className="font-mono text-[9px] text-neutral-400">
                                  {rom.regionHint}
                                </div>
                              </div>
                            )}

                            {/* Play-wear patina overlay scaled by hours played */}
                            {wearOpacity > 0.01 && (
                              <div
                                aria-hidden="true"
                                style={{ opacity: wearOpacity }}
                                className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-amber-950/60 via-transparent to-white/30 mix-blend-overlay"
                              />
                            )}
                          </div>

                          {/* Bottom Pin Notch */}
                          <div className="pt-1.5 flex items-center justify-between font-mono text-[9px] text-white/65">
                            <span>{formatDurationCompact(totalSeconds)}</span>
                            <span>{saveCountByHash.get(rom.romHash) ?? 0} saves</span>
                          </div>
                        </div>

                        {/* Wooden / Matte Shelf Plank Lip + Quick Actions */}
                        <div className="w-full mt-2.5 flex items-center justify-between gap-2 px-0.5">
                          <button
                            type="button"
                            onClick={() => onOpenGameDetail(rom)}
                            className="text-xs font-semibold truncate text-left hover:text-[#D4441F] cursor-pointer"
                          >
                            {displayTitle}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenGameDetail(rom)}
                            className="text-[11px] font-mono text-neutral-500 hover:text-[#D4441F] shrink-0 cursor-pointer"
                          >
                            Edit
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {listRoms.length > 0 && viewMode === 'list' && (
            <section aria-label="Cartridge list">
              <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] divide-y divide-neutral-200 dark:divide-[#24272E]">
                {filteredRoms.map((rom) => {
                  const sys = CONSOLE_SYSTEMS[rom.systemId];
                  const meta = gameMetaMap[rom.romHash];
                  const displayTitle = meta?.customTitle || cleanNoIntroTitle(rom.title);
                  const slotCount = saveCountByHash.get(rom.romHash) ?? 0;
                  const totalSeconds = Math.max(rom.playTimeSeconds, meta?.playTimeSeconds ?? 0);
                  return (
                    <div
                      key={rom.id}
                      className="px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-[#1F2228] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="font-mono text-[11px] font-bold text-[#D4441F] dark:text-[#FF7A52] w-12 shrink-0">
                          {sys.shortName}
                        </span>
                        <span className="font-medium text-sm truncate">{displayTitle}</span>
                        <span className="hidden md:inline font-mono text-xs text-neutral-500 shrink-0">
                          {formatDurationCompact(totalSeconds)} · {slotCount} saves
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenGameDetail(rom)}
                          className="px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#D4441F] text-xs font-medium cursor-pointer"
                        >
                          Details
                        </button>
                        <TactileButton
                          type="button"
                          onClick={() => onLaunchRom(rom)}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Launch</span>
                        </TactileButton>
                      </div>
                    </div>
                  );
                })}
              </div>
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
                      className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-5 flex flex-col justify-between gap-4 hover:border-neutral-400 dark:hover:border-[#3E4450] transition-colors"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3.5 min-w-0">
                          {meta?.customArtworkUrl && (
                            <img
                              src={meta.customArtworkUrl}
                              alt={`${displayTitle} artwork`}
                              className="w-12 h-16 rounded-lg object-cover border border-neutral-200 dark:border-[#2B2F36] shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs font-mono text-neutral-500 dark:text-neutral-400">
                              <span>
                                {sys.shortName} · {rom.regionHint} · {formatByteSize(rom.fileSizeBytes)}
                              </span>
                              {meta?.favorite && (
                                <Heart className="w-3.5 h-3.5 text-[#D4441F] fill-current shrink-0" />
                              )}
                            </div>
                            <h3 className="mt-1 font-display text-lg font-bold text-[#141518] dark:text-[#F4F4F5] truncate">
                              {displayTitle}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-mono text-neutral-500">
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
                          onClick={() => onRemoveRom(rom)}
                          aria-label={`Remove ${displayTitle}`}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="pt-3 border-t border-neutral-200 dark:border-[#24272E] flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs font-mono text-neutral-500 tabular-nums">
                          {slotCount} {slotCount === 1 ? 'save' : 'saves'} · {formatDurationCompact(totalSeconds)}
                        </span>
                        <div className="flex items-center gap-2">
                          {isSignedIn && rom.cloudSyncStatus === 'local' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onSyncRomToCloud(rom)}
                              className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#7C9A7A] text-xs font-medium cursor-pointer disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CloudUpload className="w-3.5 h-3.5 text-[#7C9A7A]" />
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
                              className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-sky-500 text-xs font-medium cursor-pointer disabled:opacity-60"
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
                            className="px-3 py-2 min-h-[38px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#D4441F] text-xs font-medium cursor-pointer"
                          >
                            Details
                          </button>
                          <TactileButton
                            type="button"
                            onClick={() => onLaunchRom(rom)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-lg bg-[#141518] dark:bg-[#24272E] hover:bg-[#D4441F] dark:hover:bg-[#D4441F] text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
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
    </div>
  );
};
