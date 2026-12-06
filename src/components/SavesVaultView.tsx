import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  CloudUpload,
  Download,
  History,
  Loader2,
  LogOut,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { formatByteSize, type PerformancePreset, type SaveSlotRecord } from '../lib/emulatorLogic';
import {
  base64ToUint8Array,
  deleteSaveSlot,
  hydrateSavePayload,
  putLocalSaveSlot,
  storeLocalSaveBackup,
  syncSaveSlotToCloud,
} from '../lib/localDb';
import {
  pushPlatformCloudSave,
  restorePlatformSaveBackup,
} from '../lib/platformApi';
import {
  DEFAULT_COMPANION_CONFIG,
  type PlatformUser,
  type SaveConflictRecord,
  type SaveSlotBackupRecord,
} from '../lib/platformTypes';
import { detectSaveConflicts } from '../lib/statsLogic';
import { CONSOLE_SYSTEMS } from '../lib/systems';
import { DinoSprite } from './DinoSprite';
import { TactileButton } from './MotionPrimitives';
import { HoldButton } from './reactbits';

interface SavesVaultViewProps {
  user: PlatformUser | null;
  localSaves: SaveSlotRecord[];
  cloudSaves: SaveSlotRecord[];
  saves: SaveSlotRecord[];
  backups: SaveSlotBackupRecord[];
  loading: boolean;
  performancePreset?: PerformancePreset;
  onRefreshSaves: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
}

interface GameSaveGroup {
  romHash: string;
  romTitle: string;
  systemId: SaveSlotRecord['systemId'];
  slots: SaveSlotRecord[];
  stateSlots: SaveSlotRecord[];
  sramSlots: SaveSlotRecord[];
  autoSlots: SaveSlotRecord[];
  latestUpdatedAt: string;
  totalBytes: number;
  syncedCount: number;
}

export const SavesVaultView: React.FC<SavesVaultViewProps> = ({
  user,
  localSaves,
  cloudSaves,
  saves,
  backups,
  loading,
  performancePreset: _performancePreset = 'balanced',
  onRefreshSaves,
  onSignOut,
  onNavigate,
}) => {
  const [syncing, setSyncing] = useState(false);
  const [syncingSlotId, setSyncingSlotId] = useState<string | null>(null);
  const [downloadingSlotId, setDownloadingSlotId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'slots' | 'history'>('slots');
  const [searchQuery, setSearchQuery] = useState('');
  const [systemFilter, setSystemFilter] = useState<string>('all');
  const [collapsedGames, setCollapsedGames] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const conflicts = useMemo(
    () => detectSaveConflicts(localSaves, cloudSaves),
    [localSaves, cloudSaves]
  );

  const groupedGames = useMemo<GameSaveGroup[]>(() => {
    const map = new Map<string, SaveSlotRecord[]>();
    for (const slot of saves) {
      const list = map.get(slot.romHash) ?? [];
      list.push(slot);
      map.set(slot.romHash, list);
    }

    const q = searchQuery.trim().toLowerCase();
    const groups: GameSaveGroup[] = [];

    for (const [romHash, list] of map.entries()) {
      const sorted = [...list].sort(
        (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
      );
      const first = sorted[0];
      if (!first) continue;
      if (systemFilter !== 'all' && first.systemId !== systemFilter) continue;
      if (
        q &&
        !first.romTitle.toLowerCase().includes(q) &&
        !sorted.some((s) => (s.slotLabel || '').toLowerCase().includes(q))
      ) {
        continue;
      }

      groups.push({
        romHash,
        romTitle: first.romTitle,
        systemId: first.systemId,
        slots: sorted,
        stateSlots: sorted
          .filter((s) => s.saveType === 'state')
          .sort((a, b) => a.slotNumber - b.slotNumber),
        sramSlots: sorted.filter((s) => s.saveType === 'sram'),
        autoSlots: sorted.filter((s) => s.saveType === 'autosave'),
        latestUpdatedAt: first.updatedAt,
        totalBytes: sorted.reduce((acc, s) => acc + s.byteSize, 0),
        syncedCount: sorted.filter((s) => s.syncStatus === 'synced').length,
      });
    }

    return groups.sort((a, b) => Date.parse(b.latestUpdatedAt) - Date.parse(a.latestUpdatedAt));
  }, [saves, searchQuery, systemFilter]);

  const availableSystems = useMemo(() => {
    const ids = new Set(saves.map((s) => s.systemId));
    return Array.from(ids);
  }, [saves]);

  const unsyncedCount = useMemo(
    () => saves.filter((s) => s.syncStatus !== 'synced').length,
    [saves]
  );

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const pending = saves.filter((s) => s.syncStatus !== 'synced');
      let syncedCount = 0;
      for (const s of pending) {
        const res = await syncSaveSlotToCloud(s);
        if (res.ok) syncedCount += 1;
      }
      await onRefreshSaves();
      if (pending.length > 0) {
        setNotice(
          syncedCount > 0
            ? `Synced ${syncedCount} save${syncedCount === 1 ? '' : 's'} with Cloud Vault.`
            : 'Vault refreshed. Sign in or retry individual slots if offline.'
        );
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleSyncSingleSlot = async (slot: SaveSlotRecord) => {
    setSyncingSlotId(slot.id);
    try {
      const res = await syncSaveSlotToCloud(slot);
      await onRefreshSaves();
      setNotice(
        res.ok
          ? `Synced "${slot.slotLabel || `Slot 0${slot.slotNumber}`}" to Cloud Vault.`
          : res.error || 'Could not sync save to Cloud Vault.'
      );
    } finally {
      setSyncingSlotId(null);
    }
  };

  const triggerBinaryDownload = (
    payloadBase64: string,
    title: string,
    slotNumber: number,
    saveType: string
  ) => {
    const bytes = base64ToUint8Array(payloadBase64);
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_slot${slotNumber}.${
      saveType === 'sram' ? 'sav' : 'state'
    }`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportSlot = async (slot: SaveSlotRecord) => {
    setDownloadingSlotId(slot.id);
    try {
      let payload = slot.payloadBase64;
      if (!payload) {
        payload = (await hydrateSavePayload(slot)) || '';
      }
      if (!payload) {
        setNotice(`Save bytes for "${slot.slotLabel || slot.romTitle}" could not be fetched from Cloud Vault.`);
        return;
      }
      triggerBinaryDownload(payload, slot.romTitle, slot.slotNumber, slot.saveType);
    } finally {
      setDownloadingSlotId(null);
    }
  };

  const handleDelete = async (slot: SaveSlotRecord) => {
    await deleteSaveSlot(slot);
    await onRefreshSaves();
    setNotice(`Removed Slot 0${slot.slotNumber} for ${slot.romTitle}.`);
  };

  const handleResolveConflict = async (
    conflict: SaveConflictRecord,
    keep: 'local' | 'cloud'
  ) => {
    const winner = keep === 'local' ? conflict.local : conflict.remote;
    const loser = keep === 'local' ? conflict.remote : conflict.local;

    const backup: SaveSlotBackupRecord = {
      id: `bak-conflict-${Date.now().toString(36)}`,
      slotId: loser.id,
      romHash: loser.romHash,
      romTitle: loser.romTitle,
      systemId: loser.systemId,
      slotNumber: loser.slotNumber,
      slotLabel: `${loser.slotLabel || `Slot 0${loser.slotNumber}`} (Archived ${keep === 'local' ? 'Cloud' : 'Local'})`,
      saveType: loser.saveType,
      payloadBase64: loser.payloadBase64,
      byteSize: loser.byteSize,
      checksum: loser.checksum,
      deviceLabel: loser.deviceLabel,
      backedUpAt: new Date().toISOString(),
    };
    await storeLocalSaveBackup(backup);

    const resolvedSlot: SaveSlotRecord = {
      ...winner,
      updatedAt: new Date().toISOString(),
      syncStatus: user ? 'synced' : 'local',
    };
    await putLocalSaveSlot(resolvedSlot);
    if (user) {
      await pushPlatformCloudSave(resolvedSlot);
    }
    await onRefreshSaves();
    setNotice(
      `Kept ${keep === 'local' ? 'local' : 'cloud'} save for ${winner.romTitle}. Previous copy archived in Version History.`
    );
  };

  const handleRestoreBackup = async (backup: SaveSlotBackupRecord) => {
    if (user) {
      const res = await restorePlatformSaveBackup(backup.id);
      if (res.restored) {
        await putLocalSaveSlot(res.restored);
      }
    } else {
      const restored: SaveSlotRecord = {
        id: backup.slotId,
        romHash: backup.romHash,
        romTitle: backup.romTitle,
        systemId: backup.systemId,
        slotNumber: backup.slotNumber,
        slotLabel: backup.slotLabel,
        saveType: backup.saveType,
        payloadBase64: backup.payloadBase64,
        byteSize: backup.byteSize,
        checksum: backup.checksum,
        deviceLabel: backup.deviceLabel,
        updatedAt: new Date().toISOString(),
        syncStatus: 'local',
      };
      await putLocalSaveSlot(restored);
    }
    await onRefreshSaves();
    setNotice(`Restored "${backup.slotLabel}" for ${backup.romTitle}.`);
  };

  const toggleAllExpanded = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    for (const g of groupedGames) {
      next[g.romHash] = !expand;
    }
    setCollapsedGames(next);
  };

  const totalBytes = saves.reduce((sum, s) => sum + s.byteSize, 0);

  const renderSlotListSection = (title: string, items: SaveSlotRecord[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
          {title} ({items.length})
        </div>
        <div className="divide-y divide-neutral-200 dark:divide-white/10 rounded-lg border border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#101217]">
          {items.map((slot) => {
            const label =
              slot.slotLabel ||
              (slot.saveType === 'sram'
                ? 'In-Game Battery Save'
                : slot.saveType === 'autosave'
                ? 'Auto-Save Checkpoint'
                : `Slot 0${slot.slotNumber}`);
            const isSynced = slot.syncStatus === 'synced';
            const isSyncBusy = syncingSlotId === slot.id;
            const isDownloadBusy = downloadingSlotId === slot.id;

            return (
              <div
                key={slot.id}
                className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {slot.thumbnailDataUrl && (
                    <img
                      src={slot.thumbnailDataUrl}
                      alt={label}
                      className="w-14 h-10 rounded object-cover border border-neutral-200 dark:border-white/10 shrink-0 bg-black"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      {slot.saveType === 'state' && (
                        <span className="px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-[#181A20] text-[10px] font-semibold text-[#F97316] shrink-0">
                          S{slot.slotNumber}
                        </span>
                      )}
                      <span className="font-medium text-sm text-[#141518] dark:text-[#F4F4F5] truncate">
                        {label}
                      </span>
                    </div>
                    <div className="text-xs text-neutral-500 tabular-nums mt-0.5 flex flex-wrap items-center gap-x-2">
                      <span>{formatByteSize(slot.byteSize)}</span>
                      <span>·</span>
                      <span>{slot.deviceLabel}</span>
                      <span>·</span>
                      <span>{new Date(slot.updatedAt).toLocaleString()}</span>
                      <span>·</span>
                      <span
                        className={
                          isSynced
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-amber-600 dark:text-amber-400 font-medium'
                        }
                      >
                        {isSynced ? 'Cloud Synced' : 'Local Only'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!isSynced && (
                    <button
                      type="button"
                      disabled={isSyncBusy}
                      onClick={() => void handleSyncSingleSlot(slot)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-xs font-semibold cursor-pointer"
                    >
                      {isSyncBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CloudUpload className="w-3.5 h-3.5" />
                      )}
                      <span>Sync</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isDownloadBusy}
                    onClick={() => void handleExportSlot(slot)}
                    aria-label={`Export ${slot.romTitle} slot ${slot.slotNumber}`}
                    className="min-w-[34px] min-h-[34px] px-2.5 rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#F97316] inline-flex items-center gap-1 text-xs font-medium cursor-pointer"
                  >
                    {isDownloadBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden md:inline">Export</span>
                  </button>
                  <HoldButton
                    size="sm"
                    holdTime={950}
                    radius={10}
                    backgroundColor="#181A20"
                    fillColor="#EF4444"
                    textColor="#F4F4F5"
                    fillTextColor="#ffffff"
                    doneLabel="Removed"
                    onHold={() => void handleDelete(slot)}
                  >
                    Hold Delete
                  </HoldButton>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-neutral-200 dark:border-white/10">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Cloud Save Vault</h1>
          <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-400">
            <span className="tabular-nums">{saves.length}</span> active save slots across{' '}
            <span className="tabular-nums">{groupedGames.length}</span> games ·{' '}
            <span className="tabular-nums">{backups.length}</span> backups ·{' '}
            <span className="tabular-nums">{formatByteSize(totalBytes)}</span> ·{' '}
            {user ? 'alawiEMU Cloud Sync Active' : 'Local IndexedDB Vault'}
          </p>
        </div>

        <TactileButton
          type="button"
          onClick={handleSyncNow}
          disabled={syncing}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] rounded-xl border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] hover:border-[#F97316] text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          <span>
            {syncing
              ? 'Syncing...'
              : unsyncedCount > 0
              ? `Sync Vault (${unsyncedCount} Pending)`
              : 'Sync Vault'}
          </span>
        </TactileButton>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-[#22C55E]/50 bg-[#22C55E]/10 px-4 py-3 text-xs font-medium text-[#141518] dark:text-[#F4F4F5]"
        >
          {notice}
        </div>
      )}

      {/* Cross-Device Conflict Resolution Panel */}
      {conflicts.length > 0 && (
        <section
          aria-label="Cross-device save conflicts"
          className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-5 space-y-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-lg font-bold">
                Cross-Device Save Conflict Detected ({conflicts.length})
              </h2>
              <p className="text-xs text-neutral-700 dark:text-neutral-300 mt-1">
                Different save versions exist on this device and your Cloud Save Vault. Choose which version to keep active; the other copy stays safely preserved in Version History.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {conflicts.map((conflict) => (
              <div
                key={conflict.slotId}
                className="bento-tile p-4 grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                <div className="space-y-2">
                  <div className="text-xs text-neutral-500">This Device (Local)</div>
                  <div className="font-semibold text-sm">{conflict.local.romTitle}</div>
                  <div className="text-xs text-neutral-500 tabular-nums">
                    {conflict.local.deviceLabel} · {new Date(conflict.local.updatedAt).toLocaleString()} · #
                    {conflict.local.checksum.slice(0, 8)}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleResolveConflict(conflict, 'local')}
                    className="px-3.5 py-2 min-h-[38px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer"
                  >
                    Keep Local &amp; Archive Cloud
                  </button>
                </div>

                <div className="space-y-2 md:border-l md:border-neutral-200 dark:md:border-white/10 md:pl-4">
                  <div className="text-xs text-neutral-500">alawiEMU Cloud Sync</div>
                  <div className="font-semibold text-sm">{conflict.remote.romTitle}</div>
                  <div className="text-xs text-neutral-500 tabular-nums">
                    {conflict.remote.deviceLabel} · {new Date(conflict.remote.updatedAt).toLocaleString()} · #
                    {conflict.remote.checksum.slice(0, 8)}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleResolveConflict(conflict, 'cloud')}
                    className="px-3.5 py-2 min-h-[38px] rounded-lg border border-neutral-300 dark:border-white/10 hover:border-[#F97316] text-xs font-semibold cursor-pointer"
                  >
                    Keep Cloud &amp; Archive Local
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section aria-label="alawiEMU Cloud Sync status" className="lg:col-span-4 space-y-6">
          <div className="bento-tile p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-bold">Cloud Save Sync</h2>
                <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                  Saves stay tied to each game and keep automatic backup history before overwriting.
                </p>
              </div>
              {user ? (
                <Cloud className="w-5 h-5 text-emerald-500 shrink-0" />
              ) : (
                <CloudOff className="w-5 h-5 text-amber-500 shrink-0" />
              )}
            </div>

            {user ? (
              <div className="space-y-4 pt-3 border-t border-neutral-200 dark:border-white/10">
                <div className="text-sm">
                  <div className="text-xs text-neutral-500">Signed in as</div>
                  <div className="font-semibold mt-0.5">{user.displayName}</div>
                  <div className="text-xs text-neutral-500 break-all">
                    @{user.username} · {user.email}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Automatic cloud sync &amp; backup protection active.</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void onSignOut();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-white/10 text-xs font-medium hover:bg-neutral-100 dark:hover:bg-[#1E2129] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4 pt-3 border-t border-neutral-200 dark:border-white/10">
                <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Create an alawiEMU account or sign in to sync named save slots and backup versions across your laptop and mobile PWA automatically.
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <TactileButton
                    type="button"
                    onClick={() => onNavigate('/signup')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Create Account</span>
                  </TactileButton>
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="px-4 py-2.5 min-h-[42px] rounded-lg border border-neutral-300 dark:border-white/10 hover:bg-neutral-100 dark:hover:bg-[#1E2129] text-xs font-medium cursor-pointer"
                  >
                    Sign In
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        <section aria-label="Saved states and backup versions" className="lg:col-span-8 space-y-4">
          {/* Tabs + Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              className="inline-flex p-1 rounded-xl bg-neutral-200/70 dark:bg-[#14161C] border border-neutral-300 dark:border-white/10"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'slots'}
                onClick={() => setActiveTab('slots')}
                className={`px-4 py-2 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                  activeTab === 'slots'
                    ? 'bg-[#F97316] text-[#08090B]'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                Active Slots ({saves.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'history'}
                onClick={() => setActiveTab('history')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                  activeTab === 'history'
                    ? 'bg-[#F97316] text-[#08090B]'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>Version History ({backups.length})</span>
              </button>
            </div>

            {activeTab === 'slots' && saves.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter games or labels..."
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] text-xs w-44"
                  />
                </div>
                {availableSystems.length > 1 && (
                  <select
                    value={systemFilter}
                    onChange={(e) => setSystemFilter(e.target.value)}
                    aria-label="Filter saves by console"
                    className="px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] text-xs"
                  >
                    <option value="all">All Consoles</option>
                    {availableSystems.map((sysId) => (
                      <option key={sysId} value={sysId}>
                        {CONSOLE_SYSTEMS[sysId]?.shortName ?? sysId}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => toggleAllExpanded(true)}
                  className="px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] hover:border-[#F97316] text-xs cursor-pointer"
                >
                  Expand All
                </button>
                <button
                  type="button"
                  onClick={() => toggleAllExpanded(false)}
                  className="px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-white/10 bg-white dark:bg-[#14161C] hover:border-[#F97316] text-xs cursor-pointer"
                >
                  Collapse All
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-16 rounded-xl bg-neutral-200 dark:bg-[#14161C] border border-neutral-300 dark:border-white/10 animate-pulse"
                />
              ))}
            </div>
          ) : activeTab === 'slots' ? (
            saves.length === 0 ? (
              <div className="bento-tile p-8 flex flex-col sm:flex-row items-center gap-6">
                <div className="w-32 h-32 rounded-2xl border border-neutral-200 dark:border-white/10 shrink-0 bg-neutral-100 dark:bg-[#101217] flex items-center justify-center">
                  <DinoSprite
                    config={DEFAULT_COMPANION_CONFIG}
                    mood="sleeping"
                    size={84}
                    showBackground
                  />
                </div>
                <div className="space-y-2.5 text-center sm:text-left">
                  <h2 className="font-display text-xl font-bold">Your Cloud Save Vault is empty</h2>
                  <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-md">
                    Load a cartridge from your library and commit a named save state or SRAM file. Every save appears here grouped by game for download, backup protection, or cross-device sync.
                  </p>
                  <div className="pt-1">
                    <TactileButton
                      type="button"
                      onClick={() => onNavigate('/library')}
                      className="px-4 py-2 min-h-[40px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer"
                    >
                      Open My Library
                    </TactileButton>
                  </div>
                </div>
              </div>
            ) : groupedGames.length === 0 ? (
              <div className="bento-tile p-8 text-center text-sm text-neutral-500">
                No saves match your current filter.
              </div>
            ) : (
              <div className="space-y-3">
                {groupedGames.map((group) => {
                  const isExpanded = !collapsedGames[group.romHash];
                  const sysName = CONSOLE_SYSTEMS[group.systemId]?.shortName ?? group.systemId;
                  const allSynced = group.syncedCount === group.slots.length;

                  return (
                    <div key={group.romHash} className="bento-tile overflow-hidden">
                      <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-neutral-50/70 dark:bg-[#181A20]/70">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedGames((prev) => ({
                              ...prev,
                              [group.romHash]: !prev[group.romHash],
                            }))
                          }
                          aria-expanded={isExpanded}
                          className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-[#F97316] shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                          )}
                          <span className="px-2 py-0.5 rounded bg-neutral-200 dark:bg-[#101217] border border-neutral-300 dark:border-white/10 text-[10px] font-semibold text-[#F97316] shrink-0">
                            {sysName}
                          </span>
                          <div className="min-w-0">
                            <div className="font-display font-bold text-sm truncate">
                              {group.romTitle}
                            </div>
                            <div className="text-[11px] text-neutral-500 tabular-nums">
                              {group.slots.length} slot{group.slots.length === 1 ? '' : 's'} ·{' '}
                              {formatByteSize(group.totalBytes)} ·{' '}
                              <span className={allSynced ? 'text-[#22C55E]' : 'text-amber-500'}>
                                {group.syncedCount}/{group.slots.length} cloud
                              </span>
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => onNavigate(`/play/rom-${group.romHash.slice(0, 12)}`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer shrink-0"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Launch</span>
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="p-4 space-y-4 border-t border-neutral-200 dark:border-white/10">
                          {renderSlotListSection('Save States', group.stateSlots)}
                          {renderSlotListSection('In-Game Battery Saves (SRAM)', group.sramSlots)}
                          {renderSlotListSection('Auto-Saves', group.autoSlots)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : backups.length === 0 ? (
            <div className="bento-tile p-8 text-center space-y-2">
              <History className="w-6 h-6 text-neutral-400 mx-auto" />
              <h2 className="font-display text-lg font-bold">No archived versions yet</h2>
              <p className="text-xs text-neutral-500 max-w-md mx-auto">
                Whenever you overwrite an existing save slot or resolve a cross-device conflict, alawiEMU automatically archives the previous snapshot here so you can restore it anytime.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {backups.map((bak) => (
                <div
                  key={bak.id}
                  className="bento-tile p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <div className="font-semibold text-sm">
                      {bak.romTitle} · <span className="text-[#22C55E]">{bak.slotLabel}</span>
                    </div>
                    <div className="text-xs text-neutral-500 tabular-nums mt-0.5">
                      {CONSOLE_SYSTEMS[bak.systemId]?.shortName ?? bak.systemId} · Archived{' '}
                      {new Date(bak.backedUpAt).toLocaleString()} · {formatByteSize(bak.byteSize)} · #
                      {bak.checksum.slice(0, 8)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleRestoreBackup(bak)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerBinaryDownload(
                          bak.payloadBase64,
                          bak.romTitle,
                          bak.slotNumber,
                          bak.saveType
                        )
                      }
                      aria-label={`Download backup ${bak.slotLabel}`}
                      className="min-w-[36px] min-h-[36px] rounded-lg border border-neutral-300 dark:border-white/10 hover:bg-neutral-100 dark:hover:bg-[#1E2129] flex items-center justify-center cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
