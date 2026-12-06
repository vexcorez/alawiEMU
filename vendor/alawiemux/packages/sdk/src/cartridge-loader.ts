import type { CartridgeFingerprint, EngineError, SystemId } from '@alawiemux/types';
import {
  BiosMismatchError,
  extractRomArchiveFromZip,
  fingerprintCartridge,
  type VirtualFileSystem,
} from '@alawiemux/vfs';
import { findSystemSpec } from './system-catalog';

export type CartridgeLoadInput =
  | { readonly kind: 'file'; readonly file: File }
  | { readonly kind: 'bytes'; readonly bytes: Uint8Array; readonly fileName: string }
  | {
      readonly kind: 'http-range';
      readonly url: string;
      readonly byteLength: number;
      readonly fileName: string;
    };

export interface CompanionRomFile {
  readonly fileName: string;
  readonly bytes: Uint8Array;
}

export interface MountedCartridgeResult {
  readonly fingerprint: CartridgeFingerprint;
  readonly headerSample: Uint8Array;
  readonly savedSram: Uint8Array | null;
  readonly romPayload: Blob | Uint8Array | null;
  readonly romFileName: string;
  readonly companionFiles: readonly CompanionRomFile[];
}

export class CartridgeMountError extends Error {
  readonly engineError: EngineError;

  constructor(engineError: EngineError) {
    super(engineError.message);
    this.engineError = engineError;
  }
}

// Allow unzipping large DS (up to 512MB) and PS1 disc archives (up to 1GB).
const MAX_AUTO_UNZIP_BYTES = 1024 * 1024 * 1024;

async function resolveInputPayload(input: CartridgeLoadInput): Promise<{
  readonly resolvedInput: CartridgeLoadInput;
  readonly romPayload: Blob | Uint8Array | null;
  readonly fileName: string;
  readonly companionFiles: readonly CompanionRomFile[];
}> {
  if (input.kind === 'http-range') {
    return {
      resolvedInput: input,
      romPayload: null,
      fileName: input.fileName,
      companionFiles: [],
    };
  }

  const rawName = input.kind === 'file' ? input.file.name : input.fileName;
  const rawSize = input.kind === 'file' ? input.file.size : input.bytes.byteLength;

  if (rawName.toLowerCase().endsWith('.zip') && rawSize > 0 && rawSize <= MAX_AUTO_UNZIP_BYTES) {
    try {
      const zipBytes =
        input.kind === 'file' ? new Uint8Array(await input.file.arrayBuffer()) : input.bytes;
      const archive = await extractRomArchiveFromZip(zipBytes);
      if (archive !== null) {
        return {
          resolvedInput: {
            kind: 'bytes',
            bytes: archive.primary.bytes,
            fileName: archive.primary.fileName,
          },
          romPayload: archive.primary.bytes,
          fileName: archive.primary.fileName,
          companionFiles: archive.companions,
        };
      }
    } catch {
      // Fall through and treat archive as raw arcade ZIP if extraction fails.
    }
  }

  return {
    resolvedInput: input,
    romPayload: input.kind === 'file' ? input.file : input.bytes,
    fileName: rawName,
    companionFiles: [],
  };
}

export async function mountAndVerifyCartridge(
  vfs: VirtualFileSystem,
  input: CartridgeLoadInput,
  fallbackSystemId?: SystemId
): Promise<MountedCartridgeResult> {
  const { resolvedInput, romPayload, fileName, companionFiles } = await resolveInputPayload(input);
  const mountPath = `/rom/${fileName}`;

  const blockSource =
    resolvedInput.kind === 'file'
      ? vfs.mount({ kind: 'file', file: resolvedInput.file, path: mountPath })
      : resolvedInput.kind === 'bytes'
        ? vfs.mount({ kind: 'bytes', bytes: resolvedInput.bytes, path: mountPath })
        : vfs.mount({
            kind: 'http-range',
            url: resolvedInput.url,
            byteLength: resolvedInput.byteLength,
            path: mountPath,
          });

  let fingerprint: CartridgeFingerprint;
  try {
    fingerprint = await fingerprintCartridge(blockSource, fileName);
  } catch (err) {
    if (fallbackSystemId !== undefined && blockSource.byteLength > 0) {
      fingerprint = {
        sha256: `${fallbackSystemId}-${blockSource.byteLength.toString(16)}`,
        systemId: fallbackSystemId,
        internalTitle: fileName.replace(/\.[^.]+$/, '') || 'Untitled Cartridge',
        region: 'World',
        fileSize: blockSource.byteLength,
        fileName,
        matchedRule: 'Caller fallback system',
      };
    } else {
      const message = err instanceof Error ? err.message : String(err);
      throw new CartridgeMountError({
        code: 'CORRUPT_HEADER',
        message,
      });
    }
  }

  const systemSpec = findSystemSpec(fingerprint.systemId);
  if (systemSpec !== undefined) {
    const missingBios = systemSpec.bios.filter(
      (bios) => bios.required && !vfs.hasBios(bios.filename)
    );
    if (missingBios.length > 0) {
      const names = missingBios.map((b) => b.filename).join(', ');
      const primaryBios = missingBios[0];
      const biosErr = new BiosMismatchError(
        primaryBios?.filename ?? names,
        `Required BIOS missing for ${systemSpec.name}: ${names}`,
        primaryBios?.sha256
      );
      throw new CartridgeMountError({
        code: biosErr.code,
        message: biosErr.message,
        detail: `Mount ${names} in Settings > System before booting ${fileName}.`,
      });
    }
  }

  const handle = vfs.open(mountPath);
  const headerSample = await handle.read(0, Math.min(4096, handle.byteLength));
  if (handle.byteLength > 65_536) {
    await handle.read(65_520, 64);
  }
  await handle.close();

  const savedSram = await vfs.readSram(fingerprint.sha256);
  return {
    fingerprint,
    headerSample,
    savedSram,
    romPayload,
    romFileName: fileName,
    companionFiles,
  };
}
