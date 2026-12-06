import type { VfsBackend, VfsStats } from '@alawiemux/types';

export const VFS_PAGE_SIZE = 65_536;
export const DESKTOP_CACHE_CAP_BYTES = 128 * 1024 * 1024;
export const MOBILE_CACHE_CAP_BYTES = 24 * 1024 * 1024;

export type PageFetcher = (
  pageIndex: number,
  offset: number,
  length: number
) => Promise<Uint8Array>;

export interface LruPageCacheOptions {
  readonly maxBytes?: number;
  readonly pageSize?: number;
  readonly backend?: VfsBackend;
}

export class LruPageCache {
  readonly pageSize: number;
  readonly maxPages: number;
  private readonly backend: VfsBackend;
  private readonly pages = new Map<string, Uint8Array>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(options: LruPageCacheOptions = {}) {
    this.pageSize = options.pageSize ?? VFS_PAGE_SIZE;
    const maxBytes = options.maxBytes ?? DESKTOP_CACHE_CAP_BYTES;
    this.maxPages = Math.max(1, Math.floor(maxBytes / this.pageSize));
    this.backend = options.backend ?? 'memory';
  }

  async readRange(
    key: string,
    fileByteLength: number,
    offset: number,
    length: number,
    fetcher: PageFetcher
  ): Promise<Uint8Array> {
    if (offset < 0 || length < 0) {
      throw new RangeError(`Invalid read bounds: offset=${offset}, length=${length}`);
    }
    if (offset >= fileByteLength || length === 0) {
      return new Uint8Array(0);
    }

    const clampedLength = Math.min(length, fileByteLength - offset);
    const out = new Uint8Array(clampedLength);
    let remaining = clampedLength;
    let cursor = offset;
    let outOffset = 0;

    while (remaining > 0) {
      const pageIndex = Math.floor(cursor / this.pageSize);
      const pageOffset = cursor - pageIndex * this.pageSize;
      const pageData = await this.getPage(key, fileByteLength, pageIndex, fetcher);
      const available = Math.max(0, pageData.byteLength - pageOffset);
      const copyLen = Math.min(remaining, available);

      if (copyLen === 0) {
        break;
      }

      out.set(pageData.subarray(pageOffset, pageOffset + copyLen), outOffset);
      cursor += copyLen;
      outOffset += copyLen;
      remaining -= copyLen;
    }

    return outOffset === clampedLength ? out : out.subarray(0, outOffset);
  }

  invalidateKey(key: string): void {
    const prefix = `${key}:`;
    for (const cacheKey of this.pages.keys()) {
      if (cacheKey.startsWith(prefix)) {
        this.pages.delete(cacheKey);
      }
    }
  }

  clear(): void {
    this.pages.clear();
  }

  getStats(): VfsStats {
    const total = this.hits + this.misses;
    return {
      backend: this.backend,
      pageSize: this.pageSize,
      cachedPages: this.pages.size,
      maxPages: this.maxPages,
      cachedBytes: this.pages.size * this.pageSize,
      maxBytes: this.maxPages * this.pageSize,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      hitRatio: total === 0 ? 1 : this.hits / total,
    };
  }

  private async getPage(
    key: string,
    fileByteLength: number,
    pageIndex: number,
    fetcher: PageFetcher
  ): Promise<Uint8Array> {
    const cacheKey = `${key}:${pageIndex}`;
    const existing = this.pages.get(cacheKey);
    if (existing !== undefined) {
      this.hits += 1;
      // Map preserves insertion order; re-insert to mark most recently used.
      this.pages.delete(cacheKey);
      this.pages.set(cacheKey, existing);
      return existing;
    }

    this.misses += 1;
    const startOffset = pageIndex * this.pageSize;
    const expectedLength = Math.min(this.pageSize, fileByteLength - startOffset);
    const fetched = await fetcher(pageIndex, startOffset, expectedLength);

    if (this.pages.size >= this.maxPages) {
      const oldestKey = this.pages.keys().next().value;
      if (oldestKey !== undefined) {
        this.pages.delete(oldestKey);
        this.evictions += 1;
      }
    }

    this.pages.set(cacheKey, fetched);
    return fetched;
  }
}

export function resolveDefaultCacheCapBytes(): number {
  if (typeof navigator === 'undefined') {
    return DESKTOP_CACHE_CAP_BYTES;
  }
  const navWithMemory = navigator as Navigator & { deviceMemory?: number };
  const isTouchMobile =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;

  if (
    isTouchMobile ||
    (navWithMemory.deviceMemory !== undefined && navWithMemory.deviceMemory <= 4)
  ) {
    return MOBILE_CACHE_CAP_BYTES;
  }
  return DESKTOP_CACHE_CAP_BYTES;
}
