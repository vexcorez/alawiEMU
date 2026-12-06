export type VfsBackend = 'opfs' | 'indexeddb' | 'memory';

export interface VfsStats {
  readonly backend: VfsBackend;
  readonly pageSize: number;
  readonly cachedPages: number;
  readonly maxPages: number;
  readonly cachedBytes: number;
  readonly maxBytes: number;
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
  readonly hitRatio: number;
}

export type VfsMountSource =
  | { readonly kind: 'file'; readonly file: File; readonly path: string }
  | { readonly kind: 'bytes'; readonly bytes: Uint8Array; readonly path: string }
  | {
      readonly kind: 'http-range';
      readonly url: string;
      readonly byteLength: number;
      readonly path: string;
    };

export interface VfsFileHandle {
  readonly path: string;
  readonly byteLength: number;
  read(offset: number, length: number): Promise<Uint8Array>;
  close(): Promise<void>;
}
