import type { VfsBackend, VfsFileHandle, VfsMountSource, VfsStats } from '@alawiemux/types';
import { VfsQuotaError } from './errors';
import { IndexedDbBlockStore } from './indexeddb-block-store';
import { LruPageCache, resolveDefaultCacheCapBytes, VFS_PAGE_SIZE } from './lru-page-cache';
import {
  type ByteBlockSource,
  FileSliceBlockSource,
  HttpRangeBlockSource,
  MemoryBlockSource,
} from './range-streamer';
import { sha256BytesHex } from './sha256-stream';

interface MountedEntry {
  readonly path: string;
  readonly source: ByteBlockSource;
}

export interface VirtualFileSystemOptions {
  readonly maxCacheBytes?: number;
  readonly preferredBackend?: VfsBackend;
}

export class VirtualFileSystem {
  private readonly backend: VfsBackend;
  private readonly cache: LruPageCache;
  private readonly mounted = new Map<string, MountedEntry>();
  private readonly biosVault = new Map<
    string,
    { readonly bytes: Uint8Array; readonly sha256: string }
  >();
  private readonly memorySaves = new Map<string, Uint8Array>();
  private readonly idbStore: IndexedDbBlockStore | null;
  private persistenceGranted = false;

  constructor(options: VirtualFileSystemOptions = {}) {
    this.backend = options.preferredBackend ?? detectBestBackend();
    this.cache = new LruPageCache({
      maxBytes: options.maxCacheBytes ?? resolveDefaultCacheCapBytes(),
      pageSize: VFS_PAGE_SIZE,
      backend: this.backend,
    });
    this.idbStore = IndexedDbBlockStore.isSupported() ? new IndexedDbBlockStore() : null;
  }

  async initialize(): Promise<{ readonly backend: VfsBackend; readonly persistent: boolean }> {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage !== undefined &&
      typeof navigator.storage.persist === 'function'
    ) {
      try {
        this.persistenceGranted = await navigator.storage.persist();
      } catch {
        this.persistenceGranted = false;
      }
    }
    return { backend: this.backend, persistent: this.persistenceGranted };
  }

  mount(source: VfsMountSource): ByteBlockSource {
    let blockSource: ByteBlockSource;
    if (source.kind === 'bytes') {
      blockSource = new MemoryBlockSource(source.bytes);
    } else if (source.kind === 'file') {
      blockSource = new FileSliceBlockSource(source.file);
    } else {
      blockSource = new HttpRangeBlockSource(source.url, source.byteLength);
    }

    this.cache.invalidateKey(source.path);
    this.mounted.set(source.path, { path: source.path, source: blockSource });
    return blockSource;
  }

  unmount(path: string): void {
    this.cache.invalidateKey(path);
    this.mounted.delete(path);
  }

  open(path: string): VfsFileHandle {
    const entry = this.mounted.get(path);
    if (entry === undefined) {
      throw new Error(`VFS path not mounted: ${path}`);
    }

    return {
      path: entry.path,
      byteLength: entry.source.byteLength,
      read: (offset: number, length: number) =>
        this.cache.readRange(
          entry.path,
          entry.source.byteLength,
          offset,
          length,
          (_pageIndex, pageOffset, expectedLength) =>
            entry.source.readBlock(pageOffset, expectedLength)
        ),
      close: async () => undefined,
    };
  }

  mountBios(
    filename: string,
    bytes: Uint8Array,
    expectedSha256?: string
  ): {
    readonly filename: string;
    readonly sha256: string;
    readonly verified: boolean;
  } {
    const sha256 = sha256BytesHex(bytes);
    const verified = expectedSha256 === undefined ? true : sha256 === expectedSha256;
    const normalizedPath = `/system/${filename}`;
    this.biosVault.set(normalizedPath, { bytes: new Uint8Array(bytes), sha256 });
    this.mount({ kind: 'bytes', bytes, path: normalizedPath });
    return { filename, sha256, verified };
  }

  hasBios(filename: string): boolean {
    return this.biosVault.has(`/system/${filename}`);
  }

  listMountedBios(): ReadonlyArray<{
    readonly path: string;
    readonly sha256: string;
    readonly byteLength: number;
  }> {
    return Array.from(this.biosVault.entries()).map(([path, entry]) => ({
      path,
      sha256: entry.sha256,
      byteLength: entry.bytes.byteLength,
    }));
  }

  getMountedBiosFiles(): ReadonlyArray<{ readonly fileName: string; readonly bytes: Uint8Array }> {
    return Array.from(this.biosVault.entries()).map(([path, entry]) => ({
      fileName: path.replace(/^\/system\//, ''),
      bytes: new Uint8Array(entry.bytes),
    }));
  }

  async writeSram(cartridgeSha256: string, sramBytes: Uint8Array): Promise<void> {
    const key = `/saves/${cartridgeSha256}.srm`;
    const sramCopy = new Uint8Array(sramBytes);
    this.memorySaves.set(key, sramCopy);

    if (this.idbStore !== null) {
      try {
        await this.idbStore.writeFile(key, sramCopy);
      } catch (err) {
        // Quota or private-browsing write rejection retains in-memory mirror.
        console.warn(new VfsQuotaError(key, err).message);
      }
    }
  }

  async readSram(cartridgeSha256: string): Promise<Uint8Array | null> {
    const key = `/saves/${cartridgeSha256}.srm`;
    const cached = this.memorySaves.get(key);
    if (cached !== undefined) {
      return new Uint8Array(cached);
    }
    if (this.idbStore !== null) {
      try {
        const stored = await this.idbStore.readFile(key);
        if (stored !== null) {
          this.memorySaves.set(key, stored);
          return new Uint8Array(stored);
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  getStats(): VfsStats {
    return this.cache.getStats();
  }

  clearCache(): void {
    this.cache.clear();
  }
}

function detectBestBackend(): VfsBackend {
  if (
    typeof navigator !== 'undefined' &&
    navigator.storage !== undefined &&
    typeof navigator.storage.getDirectory === 'function'
  ) {
    return 'opfs';
  }
  if (IndexedDbBlockStore.isSupported()) {
    return 'indexeddb';
  }
  return 'memory';
}
