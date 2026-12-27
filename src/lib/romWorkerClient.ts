import { computeFastChecksum, detectRomSystem } from './emulatorLogic';
import { cleanNoIntroTitle } from './romSanitizer';
import type { SystemId } from './systems';

export interface RomInspectResult {
  romHash: string;
  systemId: SystemId;
  detectedTitle: string;
  regionHint: string;
  confidence: 'header' | 'extension' | 'fallback';
}

export interface RomProgressEvent {
  stage: string;
  percent: number;
}

interface PendingJob<T> {
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
  onProgress?: (event: RomProgressEvent) => void;
}

let workerInstance: Worker | null = null;
const pendingJobs = new Map<string, PendingJob<unknown>>();
let jobSeq = 0;

function getWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('../workers/romWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (event: MessageEvent) => {
        const msg = event.data;
        if (!msg || !msg.requestId) return;
        const job = pendingJobs.get(msg.requestId);
        if (!job) return;
        if (msg.type === 'progress') {
          job.onProgress?.({ stage: msg.stage, percent: msg.percent });
        } else if (msg.type === 'result') {
          pendingJobs.delete(msg.requestId);
          job.resolve(msg.payload);
        } else if (msg.type === 'error') {
          pendingJobs.delete(msg.requestId);
          job.reject(new Error(msg.error || 'Worker failure'));
        }
      };
      workerInstance.onerror = () => {
        // Fallback gracefully to main thread if worker fails to load
        for (const [, job] of pendingJobs) {
          job.reject(new Error('Worker unavailable'));
        }
        pendingJobs.clear();
        workerInstance = null;
      };
    } catch {
      workerInstance = null;
    }
  }
  return workerInstance;
}

function runWorkerJob<T>(
  message: Record<string, unknown>,
  onProgress?: (event: RomProgressEvent) => void,
  timeoutMs = 10_000
): Promise<T> {
  const worker = getWorker();
  if (!worker) {
    return Promise.reject(new Error('Worker unavailable'));
  }
  const requestId = `job_${Date.now().toString(36)}_${++jobSeq}`;
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pendingJobs.delete(requestId);
      try {
        workerInstance?.terminate();
      } catch {
        // Ignore termination failures
      }
      workerInstance = null;
      reject(new Error('Worker timed out'));
    }, timeoutMs);

    pendingJobs.set(requestId, {
      resolve: (v) => {
        window.clearTimeout(timer);
        resolve(v as T);
      },
      reject: (reason) => {
        window.clearTimeout(timer);
        reject(reason);
      },
      onProgress,
    });
    worker.postMessage({ ...message, requestId });
  });
}

export async function inspectRomInWorker(
  filename: string,
  fileSize: number,
  buffer: ArrayBuffer,
  onProgress?: (event: RomProgressEvent) => void
): Promise<RomInspectResult> {
  try {
    return await runWorkerJob<RomInspectResult>(
      {
        type: 'inspect-rom',
        filename,
        fileSize,
        buffer,
      },
      onProgress
    );
  } catch {
    // Main-thread fallback: inspect up to 0x9600 bytes so SMS/ISO9660/Saturn/3DO headers work
    onProgress?.({ stage: 'Scanning cartridge header...', percent: 35 });
    const headerSlice = new Uint8Array(buffer.slice(0, Math.min(buffer.byteLength, 0x9600)));
    const detected = detectRomSystem(filename, headerSlice);

    onProgress?.({ stage: 'Computing SHA-256 fingerprint...', percent: 75 });
    let romHash: string;
    try {
      const FAST_THRESHOLD = 16 * 1024 * 1024;
      let sampleBytes: Uint8Array;
      if (buffer.byteLength > FAST_THRESHOLD) {
        const s = 65_536;
        const head = new Uint8Array(buffer, 0, s);
        const midOff = Math.max(0, Math.floor(buffer.byteLength / 2) - Math.floor(s / 2));
        const mid = new Uint8Array(buffer, midOff, s);
        const tail = new Uint8Array(buffer, buffer.byteLength - s, s);
        const tag = new TextEncoder().encode(`alawi-fast-v1:${buffer.byteLength}:`);
        sampleBytes = new Uint8Array(tag.byteLength + s * 3);
        sampleBytes.set(tag, 0);
        sampleBytes.set(head, tag.byteLength);
        sampleBytes.set(mid, tag.byteLength + s);
        sampleBytes.set(tail, tag.byteLength + s * 2);
      } else {
        sampleBytes = new Uint8Array(buffer);
      }
      const copy = new Uint8Array(sampleBytes.byteLength);
      copy.set(sampleBytes);
      const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
      romHash = Array.from(new Uint8Array(digest))
        .slice(0, 16)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      romHash = computeFastChecksum(headerSlice) + fileSize.toString(16);
    }

    onProgress?.({ stage: 'Cartridge verified', percent: 100 });
    return {
      romHash,
      systemId: detected.systemId,
      detectedTitle: cleanNoIntroTitle(detected.detectedTitle || filename),
      regionHint: detected.regionHint,
      confidence: detected.headerValid ? 'header' : 'extension',
    };
  }
}

export async function hashSaveBytesInWorker(bytes: Uint8Array): Promise<string> {
  try {
    const res = await runWorkerJob<{ digest: string }>({
      type: 'hash-buffer',
      bytes,
    });
    return res.digest;
  } catch {
    return computeFastChecksum(bytes);
  }
}

export async function compressSaveBytesInWorker(bytes: Uint8Array): Promise<Uint8Array> {
  try {
    const res = await runWorkerJob<{ bytes: Uint8Array }>({
      type: 'gzip-compress',
      bytes,
    });
    return res.bytes;
  } catch {
    return bytes;
  }
}
