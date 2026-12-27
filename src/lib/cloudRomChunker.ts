export const ROM_CHUNK_SIZE_BYTES = 8 * 1024 * 1024;
export const ROM_CHUNK_CONCURRENCY = 8;
export const USER_CLOUD_ROM_QUOTA_BYTES = 250 * 1024 * 1024;
export const BIG_ROM_THRESHOLD_BYTES = 200 * 1024 * 1024;
export const MAX_BIG_ROM_BYTES = 700 * 1024 * 1024;

export type QuotaRejectReason =
  | 'file_too_large'
  | 'big_rom_limit'
  | 'over_quota_locked'
  | 'exceeds_quota';

export interface CloudRomTransferProgress {
  readonly phase: 'uploading' | 'downloading';
  readonly completedChunks: number;
  readonly totalChunks: number;
  readonly percent: number;
}

export interface QuotaCheckResult {
  readonly allowed: boolean;
  readonly reason?: QuotaRejectReason;
  readonly usedBytes: number;
  readonly projectedBytes: number;
  readonly remainingBytes: number;
  readonly quotaBytes: number;
  readonly existingBigRomCount: number;
  readonly isIncomingBigRom: boolean;
}

export function splitBufferIntoChunks(
  buffer: ArrayBuffer,
  chunkSize = ROM_CHUNK_SIZE_BYTES
): Uint8Array[] {
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0) return [new Uint8Array(0)];
  const safeChunkSize = Math.max(1, Math.floor(chunkSize));
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += safeChunkSize) {
    const end = Math.min(offset + safeChunkSize, bytes.byteLength);
    chunks.push(bytes.subarray(offset, end));
  }
  return chunks;
}

export function assembleChunks(
  chunks: readonly Uint8Array[],
  expectedTotalBytes?: number
): ArrayBuffer {
  const computedTotal = chunks.reduce((sum, part) => sum + part.byteLength, 0);
  const totalBytes = expectedTotalBytes ?? computedTotal;
  const out = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const part of chunks) {
    if (cursor + part.byteLength > out.byteLength) {
      const remaining = Math.max(0, out.byteLength - cursor);
      out.set(part.subarray(0, remaining), cursor);
      cursor += remaining;
      break;
    }
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  return out.buffer;
}

export function checkUserQuota(
  existingSizes: readonly number[],
  incomingBytes: number,
  quotaBytes = USER_CLOUD_ROM_QUOTA_BYTES
): QuotaCheckResult {
  const validSizes = existingSizes.map((val) => (Number.isFinite(val) && val > 0 ? val : 0));
  const usedBytes = validSizes.reduce((sum, val) => sum + val, 0);
  const safeIncoming = Math.max(0, incomingBytes);
  const projectedBytes = usedBytes + safeIncoming;
  const remainingBytes = Math.max(0, quotaBytes - usedBytes);
  const existingBigRomCount = validSizes.filter((s) => s > BIG_ROM_THRESHOLD_BYTES).length;
  const isIncomingBigRom = safeIncoming > BIG_ROM_THRESHOLD_BYTES;

  let allowed = false;
  let reason: QuotaRejectReason | undefined;

  if (safeIncoming > MAX_BIG_ROM_BYTES) {
    allowed = false;
    reason = 'file_too_large';
  } else if (isIncomingBigRom && existingBigRomCount >= 1) {
    allowed = false;
    reason = 'big_rom_limit';
  } else if (usedBytes >= quotaBytes) {
    allowed = false;
    reason = 'over_quota_locked';
  } else if (isIncomingBigRom && existingBigRomCount === 0) {
    // Allow 1 large ROM (>200 MB) even if usedBytes + incomingBytes exceeds 250 MB
    allowed = true;
  } else if (projectedBytes <= quotaBytes) {
    allowed = true;
  } else {
    allowed = false;
    reason = 'exceeds_quota';
  }

  return {
    allowed,
    reason,
    usedBytes,
    projectedBytes,
    remainingBytes,
    quotaBytes,
    existingBigRomCount,
    isIncomingBigRom,
  };
}

export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  const poolSize = Math.max(1, Math.min(concurrency, items.length));
  let nextIndex = 0;

  async function runLane(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      const item = items[idx];
      if (item !== undefined) {
        results[idx] = await worker(item, idx);
      }
    }
  }

  await Promise.all(Array.from({ length: poolSize }, () => runLane()));
  return results;
}

export function formatChunkPath(userId: string, romHash: string, chunkIndex: number): string {
  const safeHash = romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  const padded = String(chunkIndex).padStart(3, '0');
  return `${userId}/chunks/${safeHash}/chunk_${padded}.bin`;
}

async function getOpfsRomsDirectory(create: boolean): Promise<FileSystemDirectoryHandle | null> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== 'function'
  ) {
    return null;
  }
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle('alawiemu-roms', { create });
  } catch {
    return null;
  }
}

export async function writeRomToOpfsCache(
  romHash: string,
  buffer: ArrayBuffer
): Promise<boolean> {
  const safeHash = romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return false;
  try {
    const dir = await getOpfsRomsDirectory(true);
    if (!dir) return false;
    const fileHandle = await dir.getFileHandle(`${safeHash}.bin`, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(new Uint8Array(buffer));
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function getRomFileFromOpfsCache(romHash: string): Promise<File | null> {
  const safeHash = romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return null;
  try {
    const dir = await getOpfsRomsDirectory(false);
    if (!dir) return null;
    const fileHandle = await dir.getFileHandle(`${safeHash}.bin`, { create: false });
    return await fileHandle.getFile();
  } catch {
    return null;
  }
}

export async function readRomFromOpfsCache(romHash: string): Promise<ArrayBuffer | null> {
  const file = await getRomFileFromOpfsCache(romHash);
  if (!file) return null;
  try {
    return await file.arrayBuffer();
  } catch {
    return null;
  }
}

export async function deleteRomFromOpfsCache(romHash: string): Promise<void> {
  const safeHash = romHash.toLowerCase().replace(/[^a-f0-9]/g, '');
  if (safeHash.length < 16) return;
  try {
    const dir = await getOpfsRomsDirectory(false);
    if (!dir) return;
    await dir.removeEntry(`${safeHash}.bin`);
  } catch {
    // Ignore missing entry
  }
}
