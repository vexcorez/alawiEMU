import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  Download,
  History,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { formatByteSize, type SaveSlotRecord } from '../lib/emulatorLogic';
import {
  deleteSaveSlot,
  putLocalSaveSlot,
  storeLocalSaveBackup,
} from '../lib/localDb';
import {
  pushPlatformCloudSave,
  restorePlatformSaveBackup,
} from '../lib/platformApi';
import type {
  PlatformUser,
  SaveConflictRecord,
  SaveSlotBackupRecord,
} from '../lib/platformTypes';
import { detectSaveConflicts } from '../lib/statsLogic';
import { CONSOLE_SYSTEMS } from '../lib/systems';
import { MascotImage } from './MascotImage';
import { TactileButton } from './MotionPrimitives';

const EMPTY_MASCOT_SRC = '/src/assets/images/mascot_dino_empty_1795895129025.jpg';

interface SavesVaultViewProps {
  user: PlatformUser | null;
  localSaves: SaveSlotRecord[];
  cloudSaves: SaveSlotRecord[];
  saves: SaveSlotRecord[];
  backups: SaveSlotBackupRecord[];
  loading: boolean;
  onRefreshSaves: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
}

export const SavesVaultView: React.FC<SavesVaultViewProps> = ({
  user,
  localSaves,
  cloudSaves,
  saves,
  backups,
  loading,
  onRefreshSaves,
  onSignOut,
  onNavigate,
}) => {
  const [syncing, setSyncing] = useState(false);
  const [activeTab, setActiveTab] = useState<'slots' | 'history'>('slots');
  const [notice, setNotice] = useState<string | null>(null);

  const conflicts = useMemo(
    () => detectSaveConflicts(localSaves, cloudSaves),
    [localSaves, cloudSaves]
  );

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      await onRefreshSaves();
    } finally {
      setSyncing(false);
    }
  };

  const handleExportPayload = (
    payloadBase64: string,
    title: string,
    slotNumber: number,
    saveType: string
  ) => {
    const binary = atob(payloadBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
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

    // Preserve the replaced version safely in backup history before syncing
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

  const totalBytes = saves.reduce((sum, s) => sum + s.byteSize, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-neutral-200 dark:border-[#24272E]">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Cloud Save Vault</h1>
          <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-400">
            <span className="font-mono tabular-nums">{saves.length}</span> active save slots ·{' '}
            <span className="font-mono tabular-nums">{backups.length}</span> version backups ·{' '}
            <span className="font-mono tabular-nums">{formatByteSize(totalBytes)}</span> ·{' '}
            {user ? 'alawiEMU Cloud Sync Active' : 'Local IndexedDB Vault'}
          </p>
        </div>

        <TactileButton
          type="button"
          onClick={handleSyncNow}
          disabled={syncing}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] hover:border-[#D4441F] text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'Syncing...' : 'Sync Vault'}</span>
        </TactileButton>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-[#7C9A7A]/50 bg-[#7C9A7A]/10 px-4 py-3 text-xs font-medium text-[#141518] dark:text-[#F4F4F5]"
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
                Different save versions exist on this device and your Cloud Save Vault. Choose which version to keep active—the other copy is always preserved in Version History.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {conflicts.map((conflict) => (
              <div
                key={conflict.slotId}
                className="rounded-lg border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-4 grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                <div className="space-y-2">
                  <div className="text-xs font-mono text-neutral-500">This Device (Local)</div>
                  <div className="font-semibold text-sm">{conflict.local.romTitle}</div>
                  <div className="text-xs font-mono text-neutral-500 tabular-nums">
                    {conflict.local.deviceLabel} · {new Date(conflict.local.updatedAt).toLocaleString()} · #
                    {conflict.local.checksum.slice(0, 8)}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResolveConflict(conflict, 'local')}
                    className="px-3.5 py-2 min-h-[38px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
                  >
                    Keep Local &amp; Archive Cloud
                  </button>
                </div>

                <div className="space-y-2 md:border-l md:border-neutral-200 dark:md:border-[#24272E] md:pl-4">
                  <div className="text-xs font-mono text-neutral-500">alawiEMU Cloud Sync</div>
                  <div className="font-semibold text-sm">{conflict.remote.romTitle}</div>
                  <div className="text-xs font-mono text-neutral-500 tabular-nums">
                    {conflict.remote.deviceLabel} · {new Date(conflict.remote.updatedAt).toLocaleString()} · #
                    {conflict.remote.checksum.slice(0, 8)}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResolveConflict(conflict, 'cloud')}
                    className="px-3.5 py-2 min-h-[38px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-[#D4441F] text-xs font-semibold cursor-pointer"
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
          <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-bold">alawiEMU Cloud Sync</h2>
                <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                  Every save binds to your cartridge SHA-256 fingerprint and preserves automatic backup versions before any overwrite.
                </p>
              </div>
              {user ? (
                <Cloud className="w-5 h-5 text-emerald-500 shrink-0" />
              ) : (
                <CloudOff className="w-5 h-5 text-amber-500 shrink-0" />
              )}
            </div>

            {user ? (
              <div className="space-y-4 pt-3 border-t border-neutral-200 dark:border-[#24272E]">
                <div className="text-sm">
                  <div className="text-xs text-neutral-500">Signed in as</div>
                  <div className="font-semibold mt-0.5">{user.displayName}</div>
                  <div className="font-mono text-xs text-neutral-500 break-all">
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
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] text-xs font-medium hover:bg-neutral-100 dark:hover:bg-[#21242A] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4 pt-3 border-t border-neutral-200 dark:border-[#24272E]">
                <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Create an alawiEMU account or sign in to sync named save slots and backup versions across your laptop and mobile PWA automatically.
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <TactileButton
                    type="button"
                    onClick={() => onNavigate('/signup')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Create Account</span>
                  </TactileButton>
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="px-4 py-2.5 min-h-[42px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:bg-neutral-100 dark:hover:bg-[#21242A] text-xs font-medium cursor-pointer"
                  >
                    Sign In
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        <section aria-label="Saved states and backup versions" className="lg:col-span-8 space-y-4">
          {/* Tabs: Active Save Slots vs Automatic Version Backups */}
          <div
            role="tablist"
            className="inline-flex p-1 rounded-lg bg-neutral-200/70 dark:bg-[#191B1F] border border-neutral-300 dark:border-[#2B2F36]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'slots'}
              onClick={() => setActiveTab('slots')}
              className={`px-4 py-2 min-h-[38px] rounded-md text-xs font-semibold cursor-pointer ${
                activeTab === 'slots'
                  ? 'bg-[#D4441F] text-white'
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
              className={`inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-md text-xs font-semibold cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-[#D4441F] text-white'
                  : 'text-neutral-600 dark:text-neutral-400'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Version History ({backups.length})</span>
            </button>
          </div>

          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-16 rounded-xl bg-neutral-200 dark:bg-[#191B1F] border border-neutral-300 dark:border-[#24272E] animate-pulse"
                />
              ))}
            </div>
          ) : activeTab === 'slots' ? (
            saves.length === 0 ? (
              <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-8 flex flex-col sm:flex-row items-center gap-6">
                <div className="w-32 h-32 rounded-xl overflow-hidden border border-neutral-200 dark:border-[#2B2F36] shrink-0 bg-[#141619]">
                  <MascotImage
                    src={EMPTY_MASCOT_SRC}
                    alt="alawiEMU plush dinosaur holding cartridges waiting for your first save"
                    aspectClass="aspect-square"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="space-y-2.5 text-center sm:text-left">
                  <h2 className="font-display text-xl font-bold">Your Cloud Save Vault is empty</h2>
                  <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-md">
                    Load a cartridge from your library and commit a named save state or SRAM file. Every save appears here for download, backup protection, or cross-device sync.
                  </p>
                  <div className="pt-1">
                    <TactileButton
                      type="button"
                      onClick={() => onNavigate('/library')}
                      className="px-4 py-2 min-h-[40px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
                    >
                      Open My Library
                    </TactileButton>
                  </div>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F]">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-[#2B2F36] text-xs text-neutral-500 dark:text-neutral-400">
                      <th scope="col" className="py-3 px-4 font-medium">Cartridge &amp; Named Slot</th>
                      <th scope="col" className="py-3 px-4 font-medium">Size</th>
                      <th scope="col" className="py-3 px-4 font-medium">Sync State</th>
                      <th scope="col" className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-[#24272E]">
                    {saves.map((slot) => (
                      <tr
                        key={slot.id}
                        className="hover:bg-neutral-50 dark:hover:bg-[#1E2127] transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-[#141518] dark:text-[#F4F4F5]">
                            {slot.romTitle}
                            {slot.slotLabel ? (
                              <span className="ml-2 font-mono text-xs text-[#D4441F] dark:text-[#FF7A52]">
                                “{slot.slotLabel}”
                              </span>
                            ) : null}
                          </div>
                          <div className="text-xs font-mono text-neutral-500">
                            {CONSOLE_SYSTEMS[slot.systemId]?.shortName ?? slot.systemId} · Slot 0{slot.slotNumber} ·{' '}
                            {slot.deviceLabel} · #{slot.checksum.slice(0, 8)}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                          {formatByteSize(slot.byteSize)}
                        </td>
                        <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                          <span
                            className={
                              slot.syncStatus === 'synced'
                                ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                : 'text-amber-600 dark:text-amber-400 font-medium'
                            }
                          >
                            {slot.syncStatus === 'synced' ? 'alawiEMU Cloud Sync' : 'Local IndexedDB'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleExportPayload(
                                  slot.payloadBase64,
                                  slot.romTitle,
                                  slot.slotNumber,
                                  slot.saveType
                                )
                              }
                              aria-label={`Export ${slot.romTitle} slot ${slot.slotNumber}`}
                              className="min-w-[36px] min-h-[36px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:bg-neutral-100 dark:hover:bg-[#24272E] flex items-center justify-center cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(slot)}
                              aria-label={`Delete ${slot.romTitle} slot ${slot.slotNumber}`}
                              className="min-w-[36px] min-h-[36px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:border-red-500/60 hover:text-red-500 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : backups.length === 0 ? (
            <div className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-8 text-center space-y-2">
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
                  className="rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <div className="font-semibold text-sm">
                      {bak.romTitle} · <span className="text-[#7C9A7A]">{bak.slotLabel}</span>
                    </div>
                    <div className="text-xs font-mono text-neutral-500 tabular-nums mt-0.5">
                      {CONSOLE_SYSTEMS[bak.systemId]?.shortName ?? bak.systemId} · Archived{' '}
                      {new Date(bak.backedUpAt).toLocaleString()} · {formatByteSize(bak.byteSize)} · #
                      {bak.checksum.slice(0, 8)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRestoreBackup(bak)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-xs font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleExportPayload(
                          bak.payloadBase64,
                          bak.romTitle,
                          bak.slotNumber,
                          bak.saveType
                        )
                      }
                      aria-label={`Download backup ${bak.slotLabel}`}
                      className="min-w-[36px] min-h-[36px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:bg-neutral-100 dark:hover:bg-[#24272E] flex items-center justify-center cursor-pointer"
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
