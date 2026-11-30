import {
  computeFastChecksum,
  resolveSaveConflict,
  type SaveSlotRecord,
} from './emulatorLogic';
import {
  deleteCloudRomBinary,
  deletePlatformCloudSave,
  downloadCloudRomBinary,
  getAuthToken,
  pushPlatformCloudSave,
  uploadCloudRomBinary,
} from './platformApi';
import type {
  CloudRomRecord,
  GameMetadataRecord,
  RomCloudStatus,
  RomEntry,
  SaveSlotBackupRecord,
} from './platformTypes';
import { cleanNoIntroTitle } from './romSanitizer';
import { inspectRomInWorker, type RomProgressEvent } from './romWorkerClient';
import { mergeLocalAndCloudRoms } from './statsLogic';
import {
  base64ToUint8Array,
  deleteCloudSave,
  deleteRomFromRemoteBucket,
  downloadRomFromRemoteBucket,
  ensureCloudConfigured,
  fetchCloudCheats,
  fetchCloudSaves,
  getCurrentSupabaseUser,
  pushCheatToSupabase,
  pushSaveToSupabase,
  uint8ArrayToBase64,
  uploadRomToRemoteBucket,
  type CloudCheatRecord,
} from './supabase';

export type { RomCloudStatus, RomEntry, RomProgressEvent };
export { base64ToUint8Array, mergeLocalAndCloudRoms, uint8ArrayToBase64 };

const DB_NAME = 'alawiemu_vault_v1';
const DB_VERSION = 3;

// In-memory digest cache to skip redundant network writes during 6-second SRAM polls
const lastSyncedSaveDigestBySlot = new Map<string, string>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('roms')) {
        db.createObjectStore('roms', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('rom_blobs')) {
        db.createObjectStore('rom_blobs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('saves')) {
        db.createObjectStore('saves', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('save_backups')) {
        db.createObjectStore('save_backups', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('cheats')) {
        db.createObjectStore('cheats', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('game_metadata')) {
        db.createObjectStore('game_metadata', { keyPath: 'romHash' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listAllRoms(): Promise<RomEntry[]> {
  try {
    const userRoms = await idbGetAll<RomEntry>('roms');
    return userRoms.sort((a, b) => Date.parse(b.lastPlayedAt) - Date.parse(a.lastPlayedAt));
  } catch {
    return [];
  }
}

export async function getRomById(id: string): Promise<RomEntry | null> {
  try {
    const found = await idbGet<RomEntry>('roms', id);
    return found ?? null;
  } catch {
    return null;
  }
}

export async function getRomBinary(id: string): Promise<ArrayBuffer | null> {
  try {
    const row = await idbGet<{ id: string; buffer: ArrayBuffer }>('rom_blobs', id);
    return row?.buffer ?? null;
  } catch {
    return null;
  }
}

export async function listLocalGameMetadata(): Promise<GameMetadataRecord[]> {
  try {
    return await idbGetAll<GameMetadataRecord>('game_metadata');
  } catch {
    return [];
  }
}

export async function putLocalGameMetadata(record: GameMetadataRecord): Promise<void> {
  try {
    await idbPut('game_metadata', {
      ...record,
      updatedAt: record.updatedAt || new Date().toISOString(),
    });
  } catch {
    // Ignore local cache write errors
  }
}

export async function importRomFile(
  file: File,
  onProgress?: (event: RomProgressEvent) => void
): Promise<RomEntry> {
  onProgress?.({ stage: 'Reading cartridge binary...', percent: 10 });
  const buffer = await file.arrayBuffer();
  const inspected = await inspectRomInWorker(file.name, file.size, buffer, onProgress);

  const now = new Date().toISOString();
  const entry: RomEntry = {
    id: `rom-${inspected.romHash.slice(0, 12)}`,
    romHash: inspected.romHash,
    title: cleanNoIntroTitle(inspected.detectedTitle || file.name),
    filename: file.name,
    systemId: inspected.systemId,
    fileSizeBytes: file.size,
    regionHint: inspected.regionHint,
    addedAt: now,
    lastPlayedAt: now,
    playTimeSeconds: 0,
    cloudSyncStatus: 'local',
  };

  await idbPut('roms', entry);
  await idbPut('rom_blobs', { id: entry.id, buffer });
  return entry;
}

export async function importRomBuffer(params: {
  filename: string;
  buffer: ArrayBuffer;
  titleOverride?: string;
  isDemoCartridge?: boolean;
  onProgress?: (event: RomProgressEvent) => void;
}): Promise<RomEntry> {
  const inspected = await inspectRomInWorker(
    params.filename,
    params.buffer.byteLength,
    params.buffer,
    params.onProgress
  );
  const now = new Date().toISOString();
  const entry: RomEntry = {
    id: `rom-${inspected.romHash.slice(0, 12)}`,
    romHash: inspected.romHash,
    title: params.titleOverride || cleanNoIntroTitle(inspected.detectedTitle || params.filename),
    filename: params.filename,
    systemId: inspected.systemId,
    fileSizeBytes: params.buffer.byteLength,
    regionHint: inspected.regionHint,
    addedAt: now,
    lastPlayedAt: now,
    playTimeSeconds: 0,
    cloudSyncStatus: 'local',
    isDemoCartridge: params.isDemoCartridge,
  };
  await idbPut('roms', entry);
  await idbPut('rom_blobs', { id: entry.id, buffer: params.buffer });
  return entry;
}

export async function cacheCloudRomLocally(
  rom: RomEntry | CloudRomRecord,
  buffer: ArrayBuffer
): Promise<RomEntry> {
  const now = new Date().toISOString();
  const existing = await getRomById(rom.id);
  const entry: RomEntry = {
    id: rom.id || `rom-${rom.romHash.slice(0, 12)}`,
    romHash: rom.romHash.toLowerCase(),
    title: rom.title,
    filename: rom.filename,
    systemId: rom.systemId,
    fileSizeBytes: buffer.byteLength || rom.fileSizeBytes,
    regionHint: rom.regionHint,
    addedAt: existing?.addedAt || ('addedAt' in rom ? rom.addedAt : rom.uploadedAt) || now,
    lastPlayedAt: existing?.lastPlayedAt || now,
    playTimeSeconds: existing?.playTimeSeconds ?? 0,
    cloudSyncStatus: 'synced',
  };

  await idbPut('roms', entry);
  await idbPut('rom_blobs', { id: entry.id, buffer });
  return entry;
}

export async function syncRomToCloudVault(
  rom: RomEntry,
  providedBuffer?: ArrayBuffer
): Promise<{ ok: boolean; cloudRom?: CloudRomRecord; error?: string }> {
  const buffer = providedBuffer ?? (await getRomBinary(rom.id));
  if (!buffer) {
    return { ok: false, error: 'Local ROM binary not found on this device.' };
  }

  const deviceLabel = detectDeviceLabel();
  let synced = false;
  let cloudRom: CloudRomRecord | undefined;
  let lastError: string | undefined;

  if (await ensureCloudConfigured()) {
    const remoteUser = await getCurrentSupabaseUser();
    if (!remoteUser) {
      return {
        ok: false,
        error: 'Cloud Vault session expired on this device. Sign out and sign back in to sync ROMs.',
      };
    }
    const mirror = await uploadRomToRemoteBucket(remoteUser, {
      romHash: rom.romHash,
      title: rom.title,
      filename: rom.filename,
      systemId: rom.systemId,
      regionHint: rom.regionHint,
      deviceLabel,
      buffer,
    });
    if (mirror.ok) {
      synced = true;
      cloudRom = mirror.cloudRom;
    } else {
      lastError = mirror.error || 'Could not upload cartridge to Cloud Vault.';
    }

    // Best-effort mirror to Express API for small ROMs only when remote Cloud Vault succeeded
    if (synced && getAuthToken() && buffer.byteLength <= 4 * 1024 * 1024) {
      await uploadCloudRomBinary({
        romHash: rom.romHash,
        title: rom.title,
        filename: rom.filename,
        systemId: rom.systemId,
        regionHint: rom.regionHint,
        deviceLabel,
        buffer,
      }).catch(() => {});
    }
  } else if (getAuthToken()) {
    const res = await uploadCloudRomBinary({
      romHash: rom.romHash,
      title: rom.title,
      filename: rom.filename,
      systemId: rom.systemId,
      regionHint: rom.regionHint,
      deviceLabel,
      buffer,
    });
    if (res.cloudRom) {
      synced = true;
      cloudRom = res.cloudRom;
    } else {
      lastError = res.error;
    }
  }

  if (synced) {
    await idbPut('roms', { ...rom, cloudSyncStatus: 'synced' }).catch(() => {});
    return { ok: true, cloudRom };
  }

  return { ok: false, error: lastError || 'Could not sync cartridge to alawiEMU Cloud Vault.' };
}

export async function getRomBinaryWithCloudFallback(
  rom: RomEntry
): Promise<{ buffer: ArrayBuffer | null; downloadedFromCloud: boolean; error?: string }> {
  const localBuffer = await getRomBinary(rom.id);
  if (localBuffer) {
    return { buffer: localBuffer, downloadedFromCloud: false };
  }

  let apiError: string | undefined;
  if (getAuthToken()) {
    const remote = await downloadCloudRomBinary(rom.romHash);
    if (remote.buffer && remote.buffer.byteLength > 0) {
      await cacheCloudRomLocally(rom, remote.buffer);
      return { buffer: remote.buffer, downloadedFromCloud: true };
    }
    apiError = remote.error;
  }

  const remoteUser = await getCurrentSupabaseUser();
  if (remoteUser) {
    const bucketBuf = await downloadRomFromRemoteBucket(remoteUser, rom.romHash);
    if (bucketBuf && bucketBuf.byteLength > 0) {
      await cacheCloudRomLocally(rom, bucketBuf);
      return { buffer: bucketBuf, downloadedFromCloud: true };
    }
  }

  if (getAuthToken() || remoteUser) {
    return {
      buffer: null,
      downloadedFromCloud: false,
      error: apiError || 'Cartridge binary not found in Cloud Vault.',
    };
  }

  return {
    buffer: null,
    downloadedFromCloud: false,
    error: 'Sign in to download this cartridge from your alawiEMU Cloud Vault.',
  };
}

export async function removeUserRom(
  id: string,
  romHash?: string,
  options: { deleteFromCloud?: boolean } = {}
): Promise<void> {
  await idbDelete('roms', id);
  await idbDelete('rom_blobs', id);

  if (options.deleteFromCloud && romHash) {
    if (getAuthToken()) {
      await deleteCloudRomBinary(romHash).catch(() => {});
    }
    const remoteUser = await getCurrentSupabaseUser();
    if (remoteUser) {
      await deleteRomFromRemoteBucket(remoteUser, romHash).catch(() => {});
    }
  }
}

export async function touchRomLastPlayed(rom: RomEntry, extraSeconds = 0): Promise<void> {
  const updated: RomEntry = {
    ...rom,
    lastPlayedAt: new Date().toISOString(),
    playTimeSeconds: rom.playTimeSeconds + extraSeconds,
  };
  await idbPut('roms', updated);
}

export async function listLocalSaves(romHash?: string): Promise<SaveSlotRecord[]> {
  try {
    const all = await idbGetAll<SaveSlotRecord>('saves');
    const filtered = romHash ? all.filter((s) => s.romHash === romHash) : all;
    return filtered.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  } catch {
    return [];
  }
}

export async function listLocalSaveBackups(romHash?: string): Promise<SaveSlotBackupRecord[]> {
  try {
    const all = await idbGetAll<SaveSlotBackupRecord>('save_backups');
    const filtered = romHash ? all.filter((b) => b.romHash === romHash) : all;
    return filtered.sort((a, b) => Date.parse(b.backedUpAt) - Date.parse(a.backedUpAt));
  } catch {
    return [];
  }
}

export async function storeLocalSaveBackup(backup: SaveSlotBackupRecord): Promise<void> {
  await idbPut('save_backups', backup).catch(() => {});
}

export async function putLocalSaveSlot(slot: SaveSlotRecord): Promise<void> {
  await idbPut('saves', slot).catch(() => {});
}

export async function listSaves(
  romHash?: string,
  extraRemoteSaves: SaveSlotRecord[] = []
): Promise<SaveSlotRecord[]> {
  const filteredLocal = await listLocalSaves(romHash);
  const remoteList: SaveSlotRecord[] = [...extraRemoteSaves];

  const cloudUser = await getCurrentSupabaseUser();
  if (cloudUser) {
    const fetched = await fetchCloudSaves(cloudUser, romHash);
    remoteList.push(...fetched);
  }

  if (remoteList.length > 0) {
    const mergedMap = new Map<string, SaveSlotRecord>();
    for (const s of filteredLocal) mergedMap.set(s.id, s);
    for (const r of remoteList) {
      if (romHash && r.romHash !== romHash) continue;
      const existing = mergedMap.get(r.id) ?? null;
      const { winner, source } = resolveSaveConflict(existing, r);
      if (winner) {
        mergedMap.set(r.id, winner);
        if (source === 'remote') {
          await idbPut('saves', winner).catch(() => {});
        }
      }
    }
    return Array.from(mergedMap.values()).sort(
      (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    );
  }

  return filteredLocal;
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone PWA';
  if (/iPad/i.test(ua)) return 'iPad PWA';
  if (/Android/i.test(ua)) return 'Android Mobile';
  if (/Macintosh/i.test(ua)) return 'macOS Desktop';
  if (/Windows/i.test(ua)) return 'Windows Desktop';
  return 'Linux Desktop';
}

export async function commitSaveSlot(params: {
  rom: RomEntry;
  slotNumber: number;
  slotLabel?: string;
  saveType: 'sram' | 'state' | 'autosave';
  payloadBase64: string;
  byteSize: number;
  thumbnailDataUrl?: string;
  skipIfUnchanged?: boolean;
}): Promise<SaveSlotRecord> {
  const checksum = computeFastChecksum(params.payloadBase64);
  const now = new Date().toISOString();
  const id = `${params.rom.romHash}:${params.saveType}:${params.slotNumber}`;

  // 6-second SRAM poll deduplication: abort redundant network writes if bytes match last synced digest
  const existing = await idbGet<SaveSlotRecord>('saves', id).catch(() => undefined);
  const lastDigest = lastSyncedSaveDigestBySlot.get(id) ?? existing?.checksum;
  if (
    params.skipIfUnchanged &&
    params.saveType === 'sram' &&
    existing &&
    lastDigest === checksum &&
    existing.syncStatus === 'synced'
  ) {
    return existing;
  }

  // Automatically archive previous version before replacing (skip noisy rapid auto-save duplicates)
  const existingAgeMs = existing ? Date.now() - Date.parse(existing.updatedAt) : Infinity;
  const shouldBackup =
    existing &&
    existing.checksum !== checksum &&
    (params.saveType === 'state' || existingAgeMs > 120_000);
  if (shouldBackup && existing) {
    const backup: SaveSlotBackupRecord = {
      id: `bak-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      slotId: existing.id,
      romHash: existing.romHash,
      romTitle: existing.romTitle,
      systemId: existing.systemId,
      slotNumber: existing.slotNumber,
      slotLabel: existing.slotLabel || `Slot 0${existing.slotNumber}`,
      saveType: existing.saveType,
      payloadBase64: existing.payloadBase64,
      byteSize: existing.byteSize,
      checksum: existing.checksum,
      deviceLabel: existing.deviceLabel,
      backedUpAt: now,
    };
    await idbPut('save_backups', backup).catch(() => {});
  }

  const record: SaveSlotRecord = {
    id,
    romHash: params.rom.romHash,
    romTitle: params.rom.title,
    systemId: params.rom.systemId,
    slotNumber: params.slotNumber,
    slotLabel: (params.slotLabel || '').trim().slice(0, 80) || undefined,
    saveType: params.saveType,
    payloadBase64: params.payloadBase64,
    byteSize: params.byteSize,
    checksum,
    deviceLabel: detectDeviceLabel(),
    thumbnailDataUrl: params.thumbnailDataUrl,
    updatedAt: now,
    syncStatus: 'local',
  };

  await idbPut('saves', record);

  // Sync directly to remote Cloud Save Vault first (supports up to 64 MB save states cleanly on Vercel)
  const cloudUser = await getCurrentSupabaseUser();
  if (cloudUser) {
    const cloudResult = await pushSaveToSupabase(cloudUser, record);
    if (cloudResult.ok) {
      record.syncStatus = 'synced';
      lastSyncedSaveDigestBySlot.set(id, checksum);
      await idbPut('saves', record);
    }
  }

  // Also mirror to Express platform API when under serverless payload limit
  if (getAuthToken() && record.byteSize <= 2_500_000) {
    const platformRes = await pushPlatformCloudSave(record);
    if (platformRes.saved) {
      record.syncStatus = 'synced';
      lastSyncedSaveDigestBySlot.set(id, checksum);
      await idbPut('saves', record);
    }
  }

  return record;
}

export async function deleteSaveSlot(save: SaveSlotRecord): Promise<void> {
  await idbDelete('saves', save.id);
  if (getAuthToken()) {
    await deletePlatformCloudSave(save.id);
  }
  const cloudUser = await getCurrentSupabaseUser();
  if (cloudUser) {
    await deleteCloudSave(cloudUser, save);
  }
}

export async function listCheatsForRom(romHash: string): Promise<CloudCheatRecord[]> {
  let savedCheats: CloudCheatRecord[] = [];
  try {
    savedCheats = await idbGetAll<CloudCheatRecord>('cheats');
  } catch {
    savedCheats = [];
  }

  const byId = new Map<string, CloudCheatRecord>();
  for (const s of savedCheats.filter((c) => c.romHash === romHash)) {
    byId.set(s.id, s);
  }

  const cloudUser = await getCurrentSupabaseUser();
  if (cloudUser) {
    const remoteCheats = await fetchCloudCheats(cloudUser, romHash);
    for (const rc of remoteCheats) {
      byId.set(rc.id, rc);
    }
  }

  return Array.from(byId.values());
}

export async function saveCheatRecord(cheat: CloudCheatRecord): Promise<CloudCheatRecord> {
  await idbPut('cheats', cheat);
  const cloudUser = await getCurrentSupabaseUser();
  if (cloudUser) {
    const res = await pushCheatToSupabase(cloudUser, cheat);
    if (res.ok) {
      cheat.syncStatus = 'synced';
      await idbPut('cheats', cheat);
    }
  }
  return cheat;
}

export async function removeCheatRecord(id: string): Promise<void> {
  await idbDelete('cheats', id);
}
