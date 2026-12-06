import { VFS_PAGE_SIZE } from './lru-page-cache';

const DB_NAME = 'alawiemux-vfs-blocks';
const DB_VERSION = 1;
const STORE_BLOCKS = 'blocks';
const STORE_META = 'meta';

interface StoredFileMeta {
  readonly path: string;
  readonly byteLength: number;
  readonly updatedAt: number;
}

export class IndexedDbBlockStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  static isSupported(): boolean {
    return typeof indexedDB !== 'undefined';
  }

  async writeFile(path: string, fileBytes: Uint8Array): Promise<void> {
    const db = await this.openDb();
    const totalPages = Math.ceil(fileBytes.byteLength / VFS_PAGE_SIZE);

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_BLOCKS, STORE_META], 'readwrite');
      const blockStore = tx.objectStore(STORE_BLOCKS);
      const metaStore = tx.objectStore(STORE_META);

      for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
        const start = pageIndex * VFS_PAGE_SIZE;
        const end = Math.min(fileBytes.byteLength, start + VFS_PAGE_SIZE);
        blockStore.put(fileBytes.slice(start, end), `${path}:${pageIndex}`);
      }

      const meta: StoredFileMeta = {
        path,
        byteLength: fileBytes.byteLength,
        updatedAt: Date.now(),
      };
      metaStore.put(meta, path);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write transaction failed'));
    });
  }

  async readPage(path: string, pageIndex: number): Promise<Uint8Array | null> {
    const db = await this.openDb();
    return new Promise<Uint8Array | null>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOCKS, 'readonly');
      const req = tx.objectStore(STORE_BLOCKS).get(`${path}:${pageIndex}`);
      req.onsuccess = () => {
        const storedPage = req.result as Uint8Array | undefined;
        resolve(storedPage ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('IndexedDB page read failed'));
    });
  }

  async readFile(path: string): Promise<Uint8Array | null> {
    const meta = await this.stat(path);
    if (meta === null) {
      return null;
    }
    const out = new Uint8Array(meta.byteLength);
    const totalPages = Math.ceil(meta.byteLength / VFS_PAGE_SIZE);
    for (let i = 0; i < totalPages; i += 1) {
      const page = await this.readPage(path, i);
      if (page !== null) {
        out.set(page, i * VFS_PAGE_SIZE);
      }
    }
    return out;
  }

  async stat(path: string): Promise<StoredFileMeta | null> {
    const db = await this.openDb();
    return new Promise<StoredFileMeta | null>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(path);
      req.onsuccess = () => {
        const storedMeta = req.result as StoredFileMeta | undefined;
        resolve(storedMeta ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('IndexedDB stat failed'));
    });
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise !== null) {
      return this.dbPromise;
    }
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_BLOCKS)) {
          db.createObjectStore(STORE_BLOCKS);
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
    });
    return this.dbPromise;
  }
}
