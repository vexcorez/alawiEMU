import type { CoreCacheSummary, SystemId } from '@alawiemux/types';
import { extractZipEntryBytes, readZipDirectory } from '@alawiemux/vfs';
import {
  EXTRACT_7Z_WORKER_URL,
  getLiveCoreSpec,
  listUniqueCoreArchives,
  type LiveLibretroCoreSpec,
} from './core-registry';
import { CoreLoadError } from './errors';

const CORE_CACHE_NAME = 'alawiemux-wasm-cores-v1';
const UTF8_DECODER = new TextDecoder('utf-8');

export interface ExtractedCoreFiles {
  readonly jsBytes: Uint8Array;
  readonly wasmBytes: Uint8Array;
  readonly threadWorkerBytes?: Uint8Array;
  readonly coreJson?: Record<string, unknown>;
}

const memoryArchiveCache = new Map<string, Uint8Array>();
const inFlightFetches = new Map<string, Promise<Uint8Array>>();
let cached7zScriptBlobUrl: string | null = null;

async function openCoreCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') {
    return null;
  }
  try {
    return await caches.open(CORE_CACHE_NAME);
  } catch {
    return null;
  }
}

async function fetchWithPersistentCache(
  url: string,
  fallbackUrl?: string,
  systemId?: SystemId,
  coreId?: string
): Promise<Uint8Array> {
  const inMem = memoryArchiveCache.get(url);
  if (inMem !== undefined) {
    return inMem;
  }

  const pending = inFlightFetches.get(url);
  if (pending !== undefined) {
    return pending;
  }

  const work = (async () => {
    const cache = await openCoreCache();
    if (cache !== null) {
      const hit = await cache.match(url);
      if (hit !== undefined && hit.ok) {
        const bytes = new Uint8Array(await hit.arrayBuffer());
        memoryArchiveCache.set(url, bytes);
        return bytes;
      }
    }

    const urls = fallbackUrl !== undefined ? [url, fallbackUrl] : [url];
    let bytes: Uint8Array<ArrayBuffer> | null = null;
    let lastStatus = 0;
    let lastError: unknown = null;

    for (const candidate of urls) {
      try {
        const response = await fetch(candidate, { mode: 'cors' });
        if (response.ok) {
          bytes = new Uint8Array(await response.arrayBuffer());
          break;
        }
        lastStatus = response.status;
      } catch (err) {
        lastError = err;
      }
    }

    if (bytes === null) {
      const detail = lastError instanceof Error ? `: ${lastError.message}` : '';
      const message =
        lastStatus > 0
          ? `HTTP ${lastStatus} while downloading core archive`
          : `Network error while downloading core archive${detail}`;
      throw new CoreLoadError(message, {
        code: 'CORE_UNAVAILABLE',
        ...(systemId !== undefined ? { systemId } : {}),
        ...(coreId !== undefined ? { coreId } : {}),
      });
    }

    memoryArchiveCache.set(url, bytes);

    if (cache !== null) {
      try {
        await cache.put(
          url,
          new Response(bytes, {
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-Alawi-Byte-Length': String(bytes.byteLength),
            },
          })
        );
      } catch (err) {
        console.warn(`CacheStorage write skipped for ${url}:`, err);
      }
    }
    return bytes;
  })();

  inFlightFetches.set(url, work);
  try {
    return await work;
  } finally {
    inFlightFetches.delete(url);
  }
}

export async function fetchCachedCoreArchive(spec: LiveLibretroCoreSpec): Promise<Uint8Array> {
  return fetchWithPersistentCache(
    spec.archiveUrl,
    spec.fallbackArchiveUrl,
    spec.systemId,
    spec.coreName
  );
}

export async function extractRetroArchZipCore(zipBytes: Uint8Array): Promise<ExtractedCoreFiles> {
  const entries = readZipDirectory(zipBytes);
  if (entries === null) {
    throw new Error('Core ZIP archive missing End of Central Directory header.');
  }

  let jsBytes: Uint8Array | null = null;
  let wasmBytes: Uint8Array | null = null;

  for (const entry of entries) {
    const isJs = entry.fullName.endsWith('.js');
    const isWasm = entry.fullName.endsWith('.wasm');
    if (!isJs && !isWasm) continue;

    const extracted = await extractZipEntryBytes(zipBytes, entry);
    if (extracted === null) continue;
    if (isJs) jsBytes = extracted;
    if (isWasm) wasmBytes = extracted;
  }

  if (jsBytes === null || wasmBytes === null) {
    throw new Error('Core ZIP archive did not contain both .js and .wasm binaries.');
  }
  return { jsBytes, wasmBytes };
}

async function get7zWorkerBlobUrl(): Promise<string> {
  if (cached7zScriptBlobUrl !== null) {
    return cached7zScriptBlobUrl;
  }
  const bytes = await fetchWithPersistentCache(EXTRACT_7Z_WORKER_URL);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  cached7zScriptBlobUrl = URL.createObjectURL(new Blob([copy], { type: 'application/javascript' }));
  return cached7zScriptBlobUrl;
}

export async function extractEjs7zCore(archiveBytes: Uint8Array): Promise<ExtractedCoreFiles> {
  const workerUrl = await get7zWorkerBlobUrl();
  return new Promise<ExtractedCoreFiles>((resolve, reject) => {
    const worker = new Worker(workerUrl);
    let jsBytes: Uint8Array | null = null;
    let wasmBytes: Uint8Array | null = null;
    let threadWorkerBytes: Uint8Array | undefined;
    let coreJson: Record<string, unknown> | undefined;

    const cleanup = () => {
      worker.terminate();
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || '7z decompression worker error'));
    };

    worker.onmessage = (event: MessageEvent<{ t?: number; file?: string; data?: Uint8Array }>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 2 && typeof msg.file === 'string' && msg.data instanceof Uint8Array) {
        if (msg.file.endsWith('.wasm')) {
          wasmBytes = msg.data;
        } else if (msg.file.endsWith('.worker.js')) {
          threadWorkerBytes = msg.data;
        } else if (msg.file.endsWith('.js')) {
          jsBytes = msg.data;
        } else if (msg.file === 'core.json') {
          try {
            coreJson = JSON.parse(UTF8_DECODER.decode(msg.data)) as Record<string, unknown>;
          } catch (err) {
            console.warn('Invalid core.json metadata in 7z archive:', err);
          }
        }
      } else if (msg.t === 1) {
        cleanup();
        if (jsBytes === null || wasmBytes === null) {
          reject(new Error('7z core archive missing .js or .wasm payload.'));
          return;
        }
        resolve({
          jsBytes,
          wasmBytes,
          ...(threadWorkerBytes !== undefined ? { threadWorkerBytes } : {}),
          ...(coreJson !== undefined ? { coreJson } : {}),
        });
      }
    };

    const copy = new Uint8Array(archiveBytes.byteLength);
    copy.set(archiveBytes);
    worker.postMessage(copy);
  });
}

type CacheListener = (summary: CoreCacheSummary) => void;

export class CorePreloader {
  private readonly listeners = new Set<CacheListener>();
  private readonly cachedUrls = new Map<string, number>();
  private preloading = false;
  private cancelled = false;
  private activeCoreName: string | null = null;
  private progressRatio = 0;

  subscribe(listener: CacheListener): () => void {
    this.listeners.add(listener);
    listener(this.getSummary());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSummary(): CoreCacheSummary {
    const unique = listUniqueCoreArchives();
    const essential = unique.filter((s) => s.essential === true);
    const cachedCoreNames: string[] = [];
    let cachedBytes = 0;
    let essentialCached = 0;

    for (const spec of unique) {
      const size = this.cachedUrls.get(spec.archiveUrl);
      if (size !== undefined) {
        cachedCoreNames.push(spec.coreName);
        cachedBytes += size;
        if (spec.essential) {
          essentialCached += 1;
        }
      }
    }

    return {
      cachedCores: cachedCoreNames.length,
      totalCores: unique.length,
      essentialCached,
      essentialTotal: essential.length,
      cachedBytes,
      cachedCoreNames,
      preloading: this.preloading,
      activeCoreName: this.activeCoreName,
      progressRatio: this.progressRatio,
    };
  }

  async inspectCache(): Promise<CoreCacheSummary> {
    const cache = await openCoreCache();
    this.cachedUrls.clear();
    if (cache !== null) {
      const unique = listUniqueCoreArchives();
      await Promise.all(
        unique.map(async (spec) => {
          const hit = await cache.match(spec.archiveUrl);
          if (hit !== undefined && hit.ok) {
            const headerLen = Number(hit.headers.get('X-Alawi-Byte-Length') ?? '0');
            if (headerLen > 0) {
              this.cachedUrls.set(spec.archiveUrl, headerLen);
            } else {
              const buf = await hit.arrayBuffer();
              this.cachedUrls.set(spec.archiveUrl, buf.byteLength);
            }
          }
        })
      );
    }
    this.notify();
    return this.getSummary();
  }

  async preloadEssential(): Promise<void> {
    const targets = listUniqueCoreArchives().filter((s) => s.essential === true);
    await this.preloadSpecs(targets);
  }

  async preloadAll(): Promise<void> {
    const canThreads = typeof SharedArrayBuffer !== 'undefined';
    const targets = listUniqueCoreArchives().filter((s) => !s.requiresThreads || canThreads);
    await this.preloadSpecs(targets);
  }

  async preloadSystem(systemId: SystemId): Promise<void> {
    const spec = getLiveCoreSpec(systemId);
    if (spec === null) return;
    await this.preloadSpecs([spec]);
  }

  cancel(): void {
    this.cancelled = true;
  }

  async clearCache(): Promise<CoreCacheSummary> {
    this.cancel();
    memoryArchiveCache.clear();
    this.cachedUrls.clear();
    if (typeof caches !== 'undefined') {
      try {
        await caches.delete(CORE_CACHE_NAME);
      } catch (err) {
        console.warn('Failed to delete core CacheStorage bucket:', err);
      }
    }
    this.notify();
    return this.getSummary();
  }

  private async preloadSpecs(specs: readonly LiveLibretroCoreSpec[]): Promise<void> {
    if (this.preloading || specs.length === 0) return;
    this.preloading = true;
    this.cancelled = false;
    this.progressRatio = 0;
    this.notify();

    try {
      const needs7z = specs.some((s) => s.provider === 'ejs-7z');
      const uncached = specs.filter((s) => !this.cachedUrls.has(s.archiveUrl));
      let completed = specs.length - uncached.length;
      const total = specs.length;
      this.progressRatio = total > 0 ? completed / total : 1;
      this.notify();

      const worker7zPromise = needs7z
        ? fetchWithPersistentCache(EXTRACT_7Z_WORKER_URL).catch(() => undefined)
        : Promise.resolve(undefined);

      let cursor = 0;
      const concurrency = Math.min(4, Math.max(1, uncached.length));

      const runWorker = async () => {
        while (!this.cancelled) {
          const idx = cursor;
          cursor += 1;
          const spec = uncached[idx];
          if (spec === undefined) break;

          this.activeCoreName = spec.coreName;
          this.notify();

          try {
            const bytes = await fetchWithPersistentCache(
              spec.archiveUrl,
              spec.fallbackArchiveUrl,
              spec.systemId,
              spec.coreName
            );
            this.cachedUrls.set(spec.archiveUrl, bytes.byteLength);
          } catch (err) {
            console.warn(`Core preload skipped for ${spec.coreName}:`, err);
          }

          completed += 1;
          this.progressRatio = total > 0 ? Math.min(1, completed / total) : 1;
          this.notify();
        }
      };

      await Promise.all([
        worker7zPromise,
        ...Array.from({ length: concurrency }, () => runWorker()),
      ]);
    } finally {
      this.preloading = false;
      this.activeCoreName = null;
      this.notify();
    }
  }

  private notify(): void {
    const snapshot = this.getSummary();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
