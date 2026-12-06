import { extractRomArchiveFromZip } from '../../vendor/alawiemux/packages/vfs/src/zip-rom-extractor';
import { computeFastChecksum, detectRomSystem } from '../lib/emulatorLogic';
import { cleanNoIntroTitle } from '../lib/romSanitizer';

export interface RomWorkerInspectRequest {
  type: 'inspect-rom';
  requestId: string;
  filename: string;
  fileSize: number;
  buffer: ArrayBuffer;
}

export interface RomWorkerCompressRequest {
  type: 'gzip-compress';
  requestId: string;
  bytes: Uint8Array;
}

export interface RomWorkerDecompressRequest {
  type: 'gzip-decompress';
  requestId: string;
  bytes: Uint8Array;
}

export interface RomWorkerHashBufferRequest {
  type: 'hash-buffer';
  requestId: string;
  bytes: Uint8Array;
}

export type RomWorkerRequest =
  | RomWorkerInspectRequest
  | RomWorkerCompressRequest
  | RomWorkerDecompressRequest
  | RomWorkerHashBufferRequest;

async function sha256Hex(buffer: ArrayBuffer | Uint8Array, takeBytes = 16): Promise<string> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .slice(0, takeBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function gzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return bytes;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy.buffer]).stream().pipeThrough(new CompressionStream('gzip'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') return bytes;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

self.onmessage = async (event: MessageEvent<RomWorkerRequest>) => {
  const msg = event.data;
  if (!msg || !msg.requestId) return;

  try {
    if (msg.type === 'inspect-rom') {
      self.postMessage({
        type: 'progress',
        requestId: msg.requestId,
        stage: 'Scanning cartridge header...',
        percent: 20,
      });

      let detectFilename = msg.filename;
      const initialHeaderLen = Math.min(msg.buffer.byteLength, 0x9600);
      let headerSlice: Uint8Array = new Uint8Array(msg.buffer, 0, initialHeaderLen);

      if (msg.filename.toLowerCase().endsWith('.zip')) {
        try {
          const archive = await extractRomArchiveFromZip(new Uint8Array(msg.buffer));
          if (archive !== null) {
            detectFilename = archive.primary.fileName;
            const extractedLen = Math.min(archive.primary.bytes.byteLength, 0x9600);
            headerSlice = archive.primary.bytes.subarray(0, extractedLen);
          }
        } catch {
          // Keep original filename & slice if ZIP inspection fails
        }
      }

      const detected = detectRomSystem(detectFilename, headerSlice);

      self.postMessage({
        type: 'progress',
        requestId: msg.requestId,
        stage: 'Computing SHA-256 fingerprint...',
        percent: 65,
      });

      let romHash: string;
      try {
        // Hash up to 2MB for fast deterministic fingerprinting on large disc images
        const sampleLen = Math.min(msg.buffer.byteLength, 2 * 1024 * 1024);
        const sampleSlice = new Uint8Array(msg.buffer, 0, sampleLen);
        romHash = await sha256Hex(sampleSlice, 16);
      } catch {
        romHash = computeFastChecksum(headerSlice) + msg.fileSize.toString(16);
      }

      const cleanTitle = cleanNoIntroTitle(detected.detectedTitle || msg.filename);

      self.postMessage({
        type: 'progress',
        requestId: msg.requestId,
        stage: 'Cartridge verified',
        percent: 100,
      });

      self.postMessage({
        type: 'result',
        requestId: msg.requestId,
        payload: {
          romHash,
          systemId: detected.systemId,
          detectedTitle: cleanTitle,
          regionHint: detected.regionHint,
          confidence: detected.headerValid ? 'header' : 'extension',
        },
      });
      return;
    }

    if (msg.type === 'hash-buffer') {
      let digest: string;
      try {
        digest = await sha256Hex(msg.bytes, 16);
      } catch {
        digest = computeFastChecksum(msg.bytes);
      }
      self.postMessage({
        type: 'result',
        requestId: msg.requestId,
        payload: { digest },
      });
      return;
    }

    if (msg.type === 'gzip-compress') {
      const compressed = await gzipBytes(msg.bytes);
      self.postMessage({
        type: 'result',
        requestId: msg.requestId,
        payload: { bytes: compressed },
      });
      return;
    }

    if (msg.type === 'gzip-decompress') {
      const decompressed = await gunzipBytes(msg.bytes);
      self.postMessage({
        type: 'result',
        requestId: msg.requestId,
        payload: { bytes: decompressed },
      });
      return;
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId: msg.requestId,
      error: err instanceof Error ? err.message : 'Worker processing failed.',
    });
  }
};
