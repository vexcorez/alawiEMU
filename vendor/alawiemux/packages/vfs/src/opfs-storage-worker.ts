// Exclusive OPFS Storage Worker: Safari, iOS Safari, and Firefox enforce single-writer
// locks on FileSystemSyncAccessHandle. Serializing every access through one worker and
// guarding handles with navigator.locks.request prevents NoModificationAllowedError.

interface OpfsWorkerRequest {
  readonly id: number;
  readonly op: 'write' | 'read' | 'delete' | 'stat';
  readonly path: string;
  readonly offset?: number;
  readonly length?: number;
  readonly data?: Uint8Array;
}

interface OpfsWorkerResponse {
  readonly id: number;
  readonly ok: boolean;
  readonly data?: Uint8Array;
  readonly size?: number;
  readonly error?: string;
}

type SyncHandle = {
  read(buffer: ArrayBufferView, options?: { at?: number }): number;
  write(buffer: ArrayBufferView, options?: { at?: number }): number;
  getSize(): number;
  truncate(newSize: number): void;
  flush(): void;
  close(): void;
};

type FileHandleWithSync = FileSystemFileHandle & {
  createSyncAccessHandle(): Promise<SyncHandle>;
};

const openHandles = new Map<string, SyncHandle>();

async function resolveFileHandle(rawPath: string, create: boolean): Promise<FileHandleWithSync> {
  const root = await navigator.storage.getDirectory();
  const segments = rawPath.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0) {
    throw new Error('Invalid empty OPFS path');
  }

  let dir = root;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const segment = segments[i];
    if (segment === undefined) {
      continue;
    }
    dir = await dir.getDirectoryHandle(segment, { create });
  }

  const fileName = segments[segments.length - 1];
  if (fileName === undefined) {
    throw new Error('Invalid OPFS filename');
  }
  return (await dir.getFileHandle(fileName, { create })) as FileHandleWithSync;
}

async function getOrOpenSyncHandle(path: string, create: boolean): Promise<SyncHandle> {
  const existing = openHandles.get(path);
  if (existing !== undefined) {
    return existing;
  }
  const fileHandle = await resolveFileHandle(path, create);
  const syncHandle = await fileHandle.createSyncAccessHandle();
  openHandles.set(path, syncHandle);
  return syncHandle;
}

async function handleRequest(req: OpfsWorkerRequest): Promise<OpfsWorkerResponse> {
  const lockName = `alawiemux-opfs:${req.path}`;
  const run = async (): Promise<OpfsWorkerResponse> => {
    try {
      if (req.op === 'write') {
        const handle = await getOrOpenSyncHandle(req.path, true);
        const bytes = req.data ?? new Uint8Array(0);
        const writeOffset = req.offset ?? 0;
        handle.write(bytes, { at: writeOffset });
        handle.flush();
        return { id: req.id, ok: true, size: handle.getSize() };
      }

      if (req.op === 'read') {
        const handle = await getOrOpenSyncHandle(req.path, false);
        const totalSize = handle.getSize();
        const offset = req.offset ?? 0;
        const length = Math.min(req.length ?? totalSize - offset, Math.max(0, totalSize - offset));
        const buffer = new Uint8Array(length);
        if (length > 0) {
          handle.read(buffer, { at: offset });
        }
        return { id: req.id, ok: true, data: buffer, size: totalSize };
      }

      if (req.op === 'stat') {
        const handle = await getOrOpenSyncHandle(req.path, false);
        return { id: req.id, ok: true, size: handle.getSize() };
      }

      if (req.op === 'delete') {
        const existing = openHandles.get(req.path);
        if (existing !== undefined) {
          existing.close();
          openHandles.delete(req.path);
        }
        const root = await navigator.storage.getDirectory();
        const segments = req.path.split('/').filter((segment) => segment.length > 0);
        let dir = root;
        for (let i = 0; i < segments.length - 1; i += 1) {
          const segment = segments[i];
          if (segment !== undefined) {
            dir = await dir.getDirectoryHandle(segment, { create: false });
          }
        }
        const fileName = segments[segments.length - 1];
        if (fileName !== undefined) {
          await dir.removeEntry(fileName);
        }
        return { id: req.id, ok: true };
      }

      return { id: req.id, ok: false, error: 'Unsupported OPFS worker operation' };
    } catch (err) {
      return {
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks) {
    return navigator.locks.request(lockName, { mode: 'exclusive' }, run);
  }
  return run();
}

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<OpfsWorkerRequest>) => {
  void handleRequest(event.data).then((response) => {
    if (response.data !== undefined) {
      workerScope.postMessage(response, [response.data.buffer]);
    } else {
      workerScope.postMessage(response);
    }
  });
};
