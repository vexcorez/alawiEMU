import type { CartridgeFingerprint, SystemId } from '@alawiemux/types';
import { VFS_PAGE_SIZE } from './lru-page-cache';
import type { ByteBlockSource } from './range-streamer';
import { StreamingSha256 } from './sha256-stream';

interface SignatureMatch {
  readonly systemId: SystemId;
  readonly internalTitle: string;
  readonly region: string;
  readonly matchedRule: string;
}

const ASCII_DECODER = new TextDecoder('ascii');

function matchesBytes(buf: Uint8Array, offset: number, expected: readonly number[]): boolean {
  if (offset < 0 || offset + expected.length > buf.byteLength) {
    return false;
  }
  for (let i = 0; i < expected.length; i += 1) {
    if (buf[offset + i] !== expected[i]) {
      return false;
    }
  }
  return true;
}

function decodeCleanAscii(buf: Uint8Array, start: number, length: number): string {
  if (start >= buf.byteLength) {
    return '';
  }
  const end = Math.min(buf.byteLength, start + length);
  const raw = ASCII_DECODER.decode(buf.subarray(start, end));
  return raw.replace(/[^\x20-\x7e]/g, '').trim();
}

function inferFromExtension(fileName: string): SystemId | null {
  const lower = fileName.toLowerCase();
  const extMap: ReadonlyArray<readonly [string, SystemId]> = [
    ['.nes', 'nes'],
    ['.unf', 'nes'],
    ['.fds', 'nes'],
    ['.sfc', 'snes'],
    ['.smc', 'snes'],
    ['.fig', 'snes'],
    ['.swc', 'snes'],
    ['.gb', 'gb'],
    ['.gbc', 'gbc'],
    ['.gba', 'gba'],
    ['.vb', 'vb'],
    ['.vboy', 'vb'],
    ['.z64', 'n64'],
    ['.n64', 'n64'],
    ['.v64', 'n64'],
    ['.nds', 'nds'],
    ['.dsi', 'nds'],
    ['.3ds', '3ds'],
    ['.cci', '3ds'],
    ['.cxi', '3ds'],
    ['.min', 'pokemini'],
    ['.mgw', 'gw'],
    ['.sms', 'sms'],
    ['.sg', 'sms'],
    ['.md', 'genesis'],
    ['.gen', 'genesis'],
    ['.smd', 'genesis'],
    ['.gg', 'gg'],
    ['.32x', 'sega32x'],
    ['.gdi', 'dreamcast'],
    ['.cdi', 'dreamcast'],
    ['.pbp', 'ps1'],
    ['.chd', 'ps1'],
    ['.cue', 'ps1'],
    ['.m3u', 'ps1'],
    ['.iso', 'ps1'],
    ['.img', 'ps1'],
    ['.mdf', 'saturn'],
    ['.ccd', 'pce'],
    ['.neo', 'arcade_neogeo'],
    ['.bin', 'genesis'],
    ['.cso', 'psp'],
    ['.pce', 'pce'],
    ['.sgx', 'pce'],
    ['.ngp', 'ngp'],
    ['.ngc', 'ngp'],
    ['.ws', 'wswan'],
    ['.wsc', 'wswan'],
    ['.a26', 'a2600'],
    ['.a52', 'a5200'],
    ['.a78', 'a7800'],
    ['.lnx', 'lynx'],
    ['.j64', 'jaguar'],
    ['.jag', 'jaguar'],
    ['.col', 'coleco'],
    ['.cv', 'coleco'],
    ['.d64', 'c64'],
    ['.prg', 'c64'],
    ['.crt', 'c64'],
    ['.d71', 'c128'],
    ['.d81', 'c128'],
    ['.mx1', 'msx'],
    ['.mx2', 'msx'],
    ['.dsk', 'msx'],
    ['.adf', 'amiga'],
    ['.hdf', 'amiga'],
    ['.tzx', 'zxspectrum'],
    ['.tap', 'zxspectrum'],
    ['.tic', 'tic80'],
    ['.wasm', 'wasm4'],
    ['.w4', 'wasm4'],
    ['.zip', 'arcade_mame'],
    ['.7z', 'arcade_mame'],
  ];

  for (const [ext, sys] of extMap) {
    if (lower.endsWith(ext)) {
      return sys;
    }
  }
  return null;
}

export function inspectHeaderBytes(header: Uint8Array, fileName: string): SignatureMatch | null {
  // WASM-4 binary module (\0asm) or AlawiEMUx built-in demo cart header (ALAW)
  if (matchesBytes(header, 0, [0x00, 0x61, 0x73, 0x6d])) {
    return {
      systemId: 'wasm4',
      internalTitle: decodeCleanAscii(header, 16, 32) || fileName.replace(/\.[^.]+$/, ''),
      region: 'World',
      matchedRule: 'WASM-4 binary magic (\\0asm)',
    };
  }

  // iNES / NES 2.0 header (NES\x1a)
  if (matchesBytes(header, 0, [0x4e, 0x45, 0x53, 0x1a])) {
    return {
      systemId: 'nes',
      internalTitle: fileName.replace(/\.[^.]+$/, ''),
      region: (header[12] ?? 0) & 0x01 ? 'PAL' : 'NTSC',
      matchedRule: 'iNES header (NES\\x1a)',
    };
  }

  // Game Boy / Game Boy Color Nintendo logo bitmap at 0x0104
  if (matchesBytes(header, 0x0104, [0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b])) {
    const cgbFlag = header[0x0143] ?? 0;
    const isGbc = cgbFlag === 0x80 || cgbFlag === 0xc0;
    const title = decodeCleanAscii(header, 0x0134, 15) || fileName.replace(/\.[^.]+$/, '');
    const region = (header[0x014a] ?? 0) === 0x00 ? 'JP' : 'World';
    return {
      systemId: isGbc ? 'gbc' : 'gb',
      internalTitle: title,
      region,
      matchedRule: isGbc ? 'Nintendo GBC logo + CGB flag (0x0143)' : 'Nintendo GB logo (0x0104)',
    };
  }

  // Game Boy Advance compressed logo at 0x04
  if (matchesBytes(header, 0x04, [0x24, 0xff, 0xae, 0x51, 0x69, 0x9a, 0xa2, 0x21])) {
    const title = decodeCleanAscii(header, 0xa0, 12) || fileName.replace(/\.[^.]+$/, '');
    const regionCode = String.fromCharCode(header[0xaf] ?? 0x45);
    const region = regionCode === 'J' ? 'JP' : regionCode === 'P' ? 'EU' : 'US';
    return {
      systemId: 'gba',
      internalTitle: title,
      region,
      matchedRule: 'Nintendo GBA logo header (0x04)',
    };
  }

  // Nintendo DS cartridge header logo at 0xC0
  if (matchesBytes(header, 0xc0, [0x24, 0xff, 0xae, 0x51, 0x69, 0x9a, 0xa2, 0x21])) {
    const title = decodeCleanAscii(header, 0x00, 12) || fileName.replace(/\.[^.]+$/, '');
    return {
      systemId: 'nds',
      internalTitle: title,
      region: 'World',
      matchedRule: 'Nintendo DS logo header (0xC0)',
    };
  }

  // Nintendo 3DS NCSD / NCCH header at 0x100
  if (
    matchesBytes(header, 0x100, [0x4e, 0x43, 0x53, 0x44]) ||
    matchesBytes(header, 0x100, [0x4e, 0x43, 0x43, 0x48])
  ) {
    const tag = decodeCleanAscii(header, 0x100, 4);
    const title = decodeCleanAscii(header, 0x150, 16) || fileName.replace(/\.[^.]+$/, '');
    return {
      systemId: '3ds',
      internalTitle: title,
      region: 'World',
      matchedRule: `Nintendo 3DS ${tag} header (0x100)`,
    };
  }

  // Nintendo 64 z64 / v64 / n64 endianness signatures
  if (
    matchesBytes(header, 0, [0x80, 0x37, 0x12, 0x40]) ||
    matchesBytes(header, 0, [0x37, 0x80, 0x40, 0x12]) ||
    matchesBytes(header, 0, [0x40, 0x12, 0x37, 0x80])
  ) {
    const title = decodeCleanAscii(header, 0x20, 20) || fileName.replace(/\.[^.]+$/, '');
    return {
      systemId: 'n64',
      internalTitle: title,
      region: 'World',
      matchedRule: 'Nintendo 64 ROM header (0x00)',
    };
  }

  // Sega Genesis / Mega Drive ("SEGA" at 0x100)
  if (matchesBytes(header, 0x100, [0x53, 0x45, 0x47, 0x41])) {
    const title = decodeCleanAscii(header, 0x120, 48) || fileName.replace(/\.[^.]+$/, '');
    return {
      systemId: 'genesis',
      internalTitle: title,
      region: decodeCleanAscii(header, 0x1f0, 3) || 'World',
      matchedRule: 'Sega Mega Drive header (0x100)',
    };
  }

  // Sega CD ("SEGADISC" / "SEGABOOT" at 0x00, 0x10, or raw 2352-byte 0x18)
  for (const scdOff of [0x00, 0x10, 0x18]) {
    const sig = decodeCleanAscii(header, scdOff, 8);
    if (sig === 'SEGADISC' || sig === 'SEGABOOT') {
      return {
        systemId: 'segacd',
        internalTitle: fileName.replace(/\.[^.]+$/, ''),
        region: 'World',
        matchedRule: 'Sega CD boot sector signature',
      };
    }
  }

  // Sega Saturn ("SEGA SEGASATURN" at 0x00, 0x10, or raw 2352-byte 0x18)
  for (const satOff of [0x00, 0x10, 0x18]) {
    const sig = decodeCleanAscii(header, satOff, 15);
    if (sig === 'SEGA SEGASATURN') {
      return {
        systemId: 'saturn',
        internalTitle: decodeCleanAscii(header, satOff + 0x60, 48) || fileName.replace(/\.[^.]+$/, ''),
        region: 'World',
        matchedRule: 'Sega Saturn disc header',
      };
    }
  }

  // 3DO Opera filesystem signature (01 5A 5A 5A 5A 5A 01)
  for (const tdoOff of [0x00, 0x10]) {
    if (matchesBytes(header, tdoOff, [0x01, 0x5a, 0x5a, 0x5a, 0x5a, 0x5a, 0x01])) {
      return {
        systemId: '3do',
        internalTitle: fileName.replace(/\.[^.]+$/, ''),
        region: 'World',
        matchedRule: '3DO Opera disc header',
      };
    }
  }

  // NEC PC-FX Hu_CD signature ("PC-FX:Hu_CD")
  for (const pcfxOff of [0x00, 0x10]) {
    if (decodeCleanAscii(header, pcfxOff, 11) === 'PC-FX:Hu_CD') {
      return {
        systemId: 'pcfx',
        internalTitle: fileName.replace(/\.[^.]+$/, ''),
        region: 'JP',
        matchedRule: 'PC-FX Hu_CD disc signature',
      };
    }
  }

  // Atari 7800 ("ATARI7800" at 0x01)
  if (decodeCleanAscii(header, 1, 9) === 'ATARI7800') {
    return {
      systemId: 'a7800',
      internalTitle: fileName.replace(/\.[^.]+$/, ''),
      region: 'World',
      matchedRule: 'ATARI7800 ROM header',
    };
  }

  // Neo Geo .neo cartridge ("NEO\x01")
  if (matchesBytes(header, 0, [0x4e, 0x45, 0x4f, 0x01])) {
    return {
      systemId: 'arcade_neogeo',
      internalTitle: fileName.replace(/\.[^.]+$/, ''),
      region: 'World',
      matchedRule: 'Neo Geo .neo header',
    };
  }

  // DOS MZ executable
  if (matchesBytes(header, 0, [0x4d, 0x5a]) && /\.exe$/i.test(fileName)) {
    return {
      systemId: 'dos',
      internalTitle: fileName.replace(/\.[^.]+$/, ''),
      region: 'World',
      matchedRule: 'DOS MZ executable',
    };
  }

  // ISO9660 Primary Volume Descriptor at sector 16:
  // - Standard 2048-byte ISO sector: CD001 at 0x8001 (32769)
  // - Raw 2352-byte MODE2/2352 PS1 .bin/.img sector: CD001 at 0x9319 (37657)
  // - Raw 2352-byte MODE1/2352 CD sector: CD001 at 0x9311 (37649)
  const isoOffsets = [0x8001, 0x9319, 0x9311] as const;
  for (const cdOffset of isoOffsets) {
    if (matchesBytes(header, cdOffset, [0x43, 0x44, 0x30, 0x30, 0x31])) {
      const systemIdent = decodeCleanAscii(header, cdOffset + 7, 32);
      const volumeIdent =
        decodeCleanAscii(header, cdOffset + 39, 32) || fileName.replace(/\.[^.]+$/, '');
      if (systemIdent.includes('PSP GAME')) {
        return {
          systemId: 'psp',
          internalTitle: volumeIdent,
          region: 'World',
          matchedRule: 'ISO9660 PVD (PSP GAME)',
        };
      }
      return {
        systemId: 'ps1',
        internalTitle: volumeIdent,
        region: 'World',
        matchedRule: cdOffset === 0x8001 ? 'ISO9660 PVD (CD001)' : 'Raw CD-ROM MODE2 PVD (PS1)',
      };
    }
  }

  // Raw CD-ROM 2352-byte sync header (00 FF*10 00) identifies an optical disc track (.bin/.img)
  if (
    matchesBytes(
      header,
      0,
      [0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00]
    )
  ) {
    return {
      systemId: 'ps1',
      internalTitle: fileName.replace(/\.[^.]+$/, ''),
      region: 'World',
      matchedRule: 'Raw CD-ROM 2352-byte sync sector (PS1)',
    };
  }

  const extSystem = inferFromExtension(fileName);
  if (extSystem !== null) {
    return {
      systemId: extSystem,
      internalTitle: fileName.replace(/\.[^.]+$/, ''),
      region: 'Unknown',
      matchedRule: `Filename extension (${fileName})`,
    };
  }

  return null;
}

export async function fingerprintCartridge(
  source: ByteBlockSource,
  fileName: string,
  chunkSize = VFS_PAGE_SIZE
): Promise<CartridgeFingerprint> {
  if (source.byteLength === 0) {
    throw new Error('CORRUPT_HEADER: Empty cartridge image (0 bytes)');
  }

  const hasher = new StreamingSha256();
  const headerBytes = new Uint8Array(Math.min(source.byteLength, 0x9600));
  const FAST_SAMPLE_THRESHOLD = 16 * 1024 * 1024;

  if (source.byteLength <= FAST_SAMPLE_THRESHOLD) {
    let offset = 0;
    while (offset < source.byteLength) {
      const readLen = Math.min(chunkSize, source.byteLength - offset);
      const chunk = await source.readBlock(offset, readLen);
      if (chunk.byteLength === 0) break;

      hasher.update(chunk);

      if (offset < headerBytes.byteLength) {
        const headerCopyLen = Math.min(chunk.byteLength, headerBytes.byteLength - offset);
        headerBytes.set(chunk.subarray(0, headerCopyLen), offset);
      }

      offset += chunk.byteLength;
    }
  } else {
    // Fast deterministic fingerprint for large optical discs / NDS ROMs (>16MB):
    // hash header (64KB) + middle (64KB) + tail (64KB) + exact byteLength (<2ms).
    const sampleSize = Math.min(VFS_PAGE_SIZE, source.byteLength);
    const headChunk = await source.readBlock(0, sampleSize);
    headerBytes.set(
      headChunk.subarray(0, Math.min(headChunk.byteLength, headerBytes.byteLength)),
      0
    );
    const midOffset = Math.max(0, Math.floor(source.byteLength / 2) - Math.floor(sampleSize / 2));
    const tailOffset = Math.max(0, source.byteLength - sampleSize);
    const [midChunk, tailChunk] = await Promise.all([
      source.readBlock(midOffset, sampleSize),
      source.readBlock(tailOffset, sampleSize),
    ]);
    const sizeTag = new TextEncoder().encode(`alawi-fast-v1:${source.byteLength}:`);
    hasher.update(sizeTag);
    hasher.update(headChunk);
    hasher.update(midChunk);
    hasher.update(tailChunk);
  }

  let matched = inspectHeaderBytes(headerBytes, fileName);
  // Large .bin / .img files (> 16MB) without Sega Genesis magic are optical disc tracks (PS1)
  if (
    matched !== null &&
    matched.systemId === 'genesis' &&
    matched.matchedRule.startsWith('Filename extension') &&
    source.byteLength > 16 * 1024 * 1024
  ) {
    matched = {
      systemId: 'ps1',
      internalTitle: fileName.replace(/\.[^.]+$/, ''),
      region: 'World',
      matchedRule: 'Optical disc .bin (>16MB, PS1)',
    };
  }
  if (matched === null) {
    throw new Error(`CORRUPT_HEADER: Unrecognized cartridge header or extension for "${fileName}"`);
  }

  return {
    sha256: hasher.digestHex(),
    systemId: matched.systemId,
    internalTitle: matched.internalTitle,
    region: matched.region,
    fileSize: source.byteLength,
    fileName,
    matchedRule: matched.matchedRule,
  };
}
