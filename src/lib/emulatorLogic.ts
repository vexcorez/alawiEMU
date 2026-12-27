import { CONSOLE_SYSTEMS, type CheatFormat, type SystemId } from './systems.ts';

export type PerformancePreset = 'low-end' | 'balanced' | 'crisp';
export type ShaderMode = 'clean' | 'lcd' | 'crt';

export interface PerformanceConfig {
  preset: PerformancePreset;
  label: string;
  renderScale: number;
  frameSkip: number;
  audioLatencyMs: number;
  rewindEnabled: boolean;
  rewindBufferSeconds: number;
  recommendedShader: ShaderMode;
  description: string;
}

export interface SaveSlotRecord {
  id: string;
  romHash: string;
  romTitle: string;
  systemId: SystemId;
  slotNumber: number;
  slotLabel?: string;
  saveType: 'sram' | 'state' | 'autosave';
  payloadBase64: string;
  byteSize: number;
  checksum: string;
  deviceLabel: string;
  coreName?: string;
  thumbnailDataUrl?: string;
  updatedAt: string;
  syncStatus: 'local' | 'synced' | 'syncing' | 'error';
}

export interface CheatValidationResult {
  valid: boolean;
  normalizedCode: string;
  error?: string;
}

export interface SaveValidationResult {
  valid: boolean;
  errors: string[];
}

export interface RomHeaderResult {
  systemId: SystemId;
  detectedTitle: string;
  headerValid: boolean;
  regionHint: string;
}

const VALID_SYSTEM_IDS = new Set<string>(Object.keys(CONSOLE_SYSTEMS));

export function getPerformancePresetConfig(preset: PerformancePreset): PerformanceConfig {
  switch (preset) {
    case 'low-end':
      return {
        preset: 'low-end',
        label: 'Low-End Safe',
        renderScale: 1,
        frameSkip: 1,
        audioLatencyMs: 96,
        rewindEnabled: false,
        rewindBufferSeconds: 0,
        recommendedShader: 'clean',
        description: 'Native 1x framebuffer, automatic frameskip, and disabled rewind to prevent thermal throttling.',
      };
    case 'crisp':
      return {
        preset: 'crisp',
        label: 'Crisp Native',
        renderScale: 2,
        frameSkip: 0,
        audioLatencyMs: 32,
        rewindEnabled: true,
        rewindBufferSeconds: 20,
        recommendedShader: 'lcd',
        description: '2x integer sharpness, zero frameskip, low-latency audio, and 20-second instant rewind.',
      };
    case 'balanced':
    default:
      return {
        preset: 'balanced',
        label: 'Balanced',
        renderScale: 1,
        frameSkip: 0,
        audioLatencyMs: 64,
        rewindEnabled: true,
        rewindBufferSeconds: 10,
        recommendedShader: 'clean',
        description: 'Full 60fps pacing with 10-second rewind buffer and moderate memory overhead.',
      };
  }
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  const slice = bytes.subarray(start, Math.min(bytes.length, start + length));
  let out = '';
  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i];
    if (ch === 0) break;
    if (ch >= 32 && ch <= 126) {
      out += String.fromCharCode(ch);
    }
  }
  return out.trim();
}

export function cleanFileTitle(filename: string): string {
  return filename
    .replace(/\.[^.]+$/, '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Untitled Cartridge';
}

export function detectRomSystem(filename: string, headerBytes?: Uint8Array): RomHeaderResult {
  const lower = filename.toLowerCase();
  const extMatch = lower.match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? `.${extMatch[1]}` : '';
  const fallbackTitle = cleanFileTitle(filename);

  // 1. Magic-byte inspection when binary header is provided
  if (headerBytes && headerBytes.length >= 16) {
    // iNES header: "NES\x1a"
    if (
      headerBytes[0] === 0x4e &&
      headerBytes[1] === 0x45 &&
      headerBytes[2] === 0x53 &&
      headerBytes[3] === 0x1a
    ) {
      return {
        systemId: 'nes',
        detectedTitle: fallbackTitle,
        headerValid: true,
        regionHint: 'iNES',
      };
    }

    // N64 magic words (big-endian .z64, byteswapped .v64, little-endian .n64)
    const n64Word =
      (((headerBytes[0] << 24) |
        (headerBytes[1] << 16) |
        (headerBytes[2] << 8) |
        headerBytes[3]) >>>
        0);
    if (n64Word === 0x80371240 || n64Word === 0x37804012 || n64Word === 0x40123780) {
      const internalTitle = headerBytes.length >= 52 ? readAscii(headerBytes, 0x20, 20) : '';
      return {
        systemId: 'n64',
        detectedTitle: internalTitle.length >= 3 ? internalTitle : fallbackTitle,
        headerValid: true,
        regionHint: n64Word === 0x80371240 ? 'Z64 Big-Endian' : 'N64 Swapped',
      };
    }

    // 3DS NCSD / NCCH header at 0x100
    if (headerBytes.length >= 0x104) {
      const sig3ds = readAscii(headerBytes, 0x100, 4);
      if (sig3ds === 'NCSD' || sig3ds === 'NCCH') {
        return {
          systemId: '3ds',
          detectedTitle: fallbackTitle,
          headerValid: true,
          regionHint: sig3ds,
        };
      }
    }

    // PSP CISO compressed header "CISO" or PBP "\x00PBP"
    if (
      (headerBytes[0] === 0x43 && headerBytes[1] === 0x49 && headerBytes[2] === 0x53 && headerBytes[3] === 0x4f) ||
      (headerBytes[0] === 0x00 && headerBytes[1] === 0x50 && headerBytes[2] === 0x42 && headerBytes[3] === 0x50)
    ) {
      return {
        systemId: 'psp',
        detectedTitle: fallbackTitle,
        headerValid: true,
        regionHint: headerBytes[0] === 0x43 ? 'CSO Compressed' : 'PBP EBOOT',
      };
    }

    // GBA Nintendo Logo fixed first bytes at 0x04: 0x24 0xFF 0xAE 0x51
    if (
      headerBytes.length >= 0xb0 &&
      headerBytes[0x04] === 0x24 &&
      headerBytes[0x05] === 0xff &&
      headerBytes[0x06] === 0xae &&
      headerBytes[0x07] === 0x51
    ) {
      const gbaTitle = readAscii(headerBytes, 0xa0, 12);
      const gameCode = readAscii(headerBytes, 0xac, 4);
      return {
        systemId: 'gba',
        detectedTitle: gbaTitle.length >= 3 ? gbaTitle : fallbackTitle,
        headerValid: true,
        regionHint: gameCode || 'GBA',
      };
    }

    // GB / GBC Nintendo logo at 0x104: 0xCE 0xED 0x66 0x66
    if (
      headerBytes.length >= 0x144 &&
      headerBytes[0x104] === 0xce &&
      headerBytes[0x105] === 0xed &&
      headerBytes[0x106] === 0x66 &&
      headerBytes[0x107] === 0x66
    ) {
      const cgbFlag = headerBytes[0x143];
      const isGbc = cgbFlag === 0x80 || cgbFlag === 0xc0 || ext === '.gbc';
      const gbTitle = readAscii(headerBytes, 0x134, 15);
      return {
        systemId: isGbc ? 'gbc' : 'gb',
        detectedTitle: gbTitle.length >= 3 ? gbTitle : fallbackTitle,
        headerValid: true,
        regionHint: isGbc ? 'CGB' : 'DMG',
      };
    }

    // NDS header: game title at 0x00 (12 bytes), gamecode at 0x0C (4 bytes), Nintendo logo at 0xC0 (0x24 0xFF 0xAE 0x51)
    if (
      headerBytes.length >= 0xc4 &&
      headerBytes[0xc0] === 0x24 &&
      headerBytes[0xc1] === 0xff &&
      headerBytes[0xc2] === 0xae &&
      headerBytes[0xc3] === 0x51
    ) {
      const ndsTitle = readAscii(headerBytes, 0x00, 12);
      const ndsCode = readAscii(headerBytes, 0x0c, 4);
      return {
        systemId: 'nds',
        detectedTitle: ndsTitle.length >= 3 ? ndsTitle : fallbackTitle,
        headerValid: true,
        regionHint: ndsCode || 'NTR',
      };
    }

    // Atari Lynx ("LYNX" magic at 0x00)
    if (
      headerBytes[0] === 0x4c &&
      headerBytes[1] === 0x59 &&
      headerBytes[2] === 0x4e &&
      headerBytes[3] === 0x58
    ) {
      return {
        systemId: 'lynx',
        detectedTitle: fallbackTitle,
        headerValid: true,
        regionHint: 'Lynx',
      };
    }

    // Sega Master System ("TMR SEGA" at 0x7FF0)
    if (
      headerBytes.length >= 0x7ff8 &&
      headerBytes[0x7ff0] === 0x54 &&
      headerBytes[0x7ff1] === 0x4d &&
      headerBytes[0x7ff2] === 0x52 &&
      headerBytes[0x7ff3] === 0x20 &&
      headerBytes[0x7ff4] === 0x53 &&
      headerBytes[0x7ff5] === 0x45 &&
      headerBytes[0x7ff6] === 0x47 &&
      headerBytes[0x7ff7] === 0x41
    ) {
      return {
        systemId: ext === '.gg' ? 'gg' : 'sms',
        detectedTitle: fallbackTitle,
        headerValid: true,
        regionHint: ext === '.gg' ? 'Game Gear' : 'SMS',
      };
    }

    // Sega 32X / Genesis / Mega Drive ("SEGA 32X" / "SEGA" at 0x100)
    if (
      headerBytes.length >= 0x104 &&
      headerBytes[0x100] === 0x53 &&
      headerBytes[0x101] === 0x45 &&
      headerBytes[0x102] === 0x47 &&
      headerBytes[0x103] === 0x41
    ) {
      const consoleIdent = readAscii(headerBytes, 0x100, 16);
      const is32x = consoleIdent.includes('32X') || ext === '.32x';
      const mdTitle = headerBytes.length >= 0x150 ? readAscii(headerBytes, 0x120, 48) : '';
      return {
        systemId: is32x ? 'sega32x' : 'md',
        detectedTitle: mdTitle.length >= 3 ? mdTitle : fallbackTitle,
        headerValid: true,
        regionHint: is32x ? '32X' : 'MD',
      };
    }

    // Atari 7800 ("ATARI7800" at 0x01)
    if (headerBytes.length >= 10 && readAscii(headerBytes, 1, 9) === 'ATARI7800') {
      return {
        systemId: 'a7800',
        detectedTitle: fallbackTitle,
        headerValid: true,
        regionHint: 'Atari 7800',
      };
    }

    // Neo Geo .neo header ("NEO\x01" at 0x00)
    if (
      headerBytes[0] === 0x4e &&
      headerBytes[1] === 0x45 &&
      headerBytes[2] === 0x4f &&
      headerBytes[3] === 0x01
    ) {
      return {
        systemId: 'arcade_neogeo',
        detectedTitle: fallbackTitle,
        headerValid: true,
        regionHint: 'Neo Geo',
      };
    }

    // DOS MZ executable header ("MZ" with .exe/.com extension)
    if (
      headerBytes[0] === 0x4d &&
      headerBytes[1] === 0x5a &&
      (ext === '.exe' || ext === '.com')
    ) {
      return {
        systemId: 'dos',
        detectedTitle: fallbackTitle,
        headerValid: true,
        regionHint: 'MS-DOS',
      };
    }

    // Sega CD boot sector signature ("SEGADISC" / "SEGABOOT" at 0x00, 0x10, or raw 2352-byte 0x18)
    for (const scdOff of [0x00, 0x10, 0x18]) {
      if (headerBytes.length >= scdOff + 8) {
        const sig = readAscii(headerBytes, scdOff, 8);
        if (sig === 'SEGADISC' || sig === 'SEGABOOT') {
          return {
            systemId: 'segacd',
            detectedTitle: fallbackTitle,
            headerValid: true,
            regionHint: 'Sega CD',
          };
        }
      }
    }

    // Sega Saturn disc header ("SEGA SEGASATURN" at 0x00, 0x10, or raw 2352-byte 0x18)
    for (const satOff of [0x00, 0x10, 0x18]) {
      if (headerBytes.length >= satOff + 15) {
        const sig = readAscii(headerBytes, satOff, 15);
        if (sig === 'SEGA SEGASATURN') {
          const satTitle = headerBytes.length >= satOff + 0x60 + 48 ? readAscii(headerBytes, satOff + 0x60, 48) : '';
          return {
            systemId: 'saturn',
            detectedTitle: satTitle.length >= 3 ? satTitle : fallbackTitle,
            headerValid: true,
            regionHint: 'Saturn',
          };
        }
      }
    }

    // 3DO Opera filesystem signature (01 5A 5A 5A 5A 5A 01 at 0x00 or 0x10)
    for (const tdoOff of [0x00, 0x10]) {
      if (
        headerBytes.length >= tdoOff + 7 &&
        headerBytes[tdoOff] === 0x01 &&
        headerBytes[tdoOff + 1] === 0x5a &&
        headerBytes[tdoOff + 2] === 0x5a &&
        headerBytes[tdoOff + 3] === 0x5a &&
        headerBytes[tdoOff + 4] === 0x5a &&
        headerBytes[tdoOff + 5] === 0x5a &&
        headerBytes[tdoOff + 6] === 0x01
      ) {
        return {
          systemId: '3do',
          detectedTitle: fallbackTitle,
          headerValid: true,
          regionHint: '3DO',
        };
      }
    }

    // NEC PC-FX Hu_CD signature ("PC-FX:Hu_CD" at 0x00 or 0x10)
    for (const pcfxOff of [0x00, 0x10]) {
      if (headerBytes.length >= pcfxOff + 11 && readAscii(headerBytes, pcfxOff, 11) === 'PC-FX:Hu_CD') {
        return {
          systemId: 'pcfx',
          detectedTitle: fallbackTitle,
          headerValid: true,
          regionHint: 'PC-FX',
        };
      }
    }

    // SNES LoROM/HiROM internal header check (with optional 512-byte SMC copier header)
    if (ext === '.sfc' || ext === '.smc' || ext === '.fig' || ext === '.swc' || ext === '.bs') {
      const candidates = [0x7fc0, 0xffc0, 0x81c0, 0x101c0];
      for (const off of candidates) {
        if (headerBytes.length >= off + 0x20) {
          const complement = headerBytes[off + 0x1c] | (headerBytes[off + 0x1d] << 8);
          const checksum = headerBytes[off + 0x1e] | (headerBytes[off + 0x1f] << 8);
          if ((complement ^ checksum) === 0xffff) {
            const snesTitle = readAscii(headerBytes, off, 21);
            return {
              systemId: 'snes',
              detectedTitle: snesTitle.length >= 2 ? snesTitle : fallbackTitle,
              headerValid: true,
              regionHint: off >= 0x81c0 && (off === 0x81c0 || off === 0x101c0) ? 'SMC' : 'SNES',
            };
          }
        }
      }
    }

    // ISO9660 Primary Volume Descriptor (CD001 at 0x8001, 0x9319, or 0x9311) -> PSP GAME vs Sega/3DO/PS1
    for (const cdOffset of [0x8001, 0x9319, 0x9311]) {
      if (
        headerBytes.length >= cdOffset + 71 &&
        headerBytes[cdOffset] === 0x43 &&
        headerBytes[cdOffset + 1] === 0x44 &&
        headerBytes[cdOffset + 2] === 0x30 &&
        headerBytes[cdOffset + 3] === 0x30 &&
        headerBytes[cdOffset + 4] === 0x31
      ) {
        const systemIdent = readAscii(headerBytes, cdOffset + 7, 32);
        const volumeIdent = readAscii(headerBytes, cdOffset + 39, 32);
        if (systemIdent.includes('PSP GAME')) {
          return {
            systemId: 'psp',
            detectedTitle: volumeIdent.length >= 3 ? volumeIdent : fallbackTitle,
            headerValid: true,
            regionHint: 'PSP UMD',
          };
        }
        if (systemIdent.includes('SEGA') && (ext === '.iso' || ext === '.bin')) {
          const isSat = systemIdent.includes('SATURN');
          return {
            systemId: isSat ? 'saturn' : 'segacd',
            detectedTitle: volumeIdent.length >= 3 ? volumeIdent : fallbackTitle,
            headerValid: true,
            regionHint: isSat ? 'Saturn ISO' : 'Sega CD ISO',
          };
        }
        return {
          systemId: 'psx',
          detectedTitle: volumeIdent.length >= 3 ? volumeIdent : fallbackTitle,
          headerValid: true,
          regionHint: 'PS1 ISO',
        };
      }
    }

    // Raw 2352-byte CD-ROM sync header (00 FF*10 00) -> optical disc track (PS1 default)
    if (
      headerBytes.length >= 16 &&
      headerBytes[0] === 0x00 &&
      headerBytes[1] === 0xff &&
      headerBytes[2] === 0xff &&
      headerBytes[3] === 0xff &&
      headerBytes[10] === 0xff &&
      headerBytes[11] === 0x00
    ) {
      return {
        systemId: 'psx',
        detectedTitle: fallbackTitle,
        headerValid: true,
        regionHint: 'PS1 BIN',
      };
    }
  }

  // 2. Deterministic extension fallback for ambiguous archive/disc extensions
  if (ext === '.zip' || ext === '.7z') {
    return {
      systemId: 'arcade_mame',
      detectedTitle: fallbackTitle,
      headerValid: false,
      regionHint: 'Arcade',
    };
  }
  if (ext === '.iso') {
    return {
      systemId: 'psx',
      detectedTitle: fallbackTitle,
      headerValid: false,
      regionHint: 'Disc ISO',
    };
  }
  if (ext === '.m3u') {
    return {
      systemId: 'psx',
      detectedTitle: fallbackTitle,
      headerValid: false,
      regionHint: 'Multi-Disc',
    };
  }

  // 3. Fallback to extension mapping
  for (const sys of Object.values(CONSOLE_SYSTEMS)) {
    if (sys.extensions.includes(ext)) {
      return {
        systemId: sys.id,
        detectedTitle: fallbackTitle,
        headerValid: false,
        regionHint: sys.shortName,
      };
    }
  }

  return {
    systemId: 'gba',
    detectedTitle: fallbackTitle,
    headerValid: false,
    regionHint: 'Auto',
  };
}

export function validateCheatCode(format: CheatFormat, rawCode: string): CheatValidationResult {
  const cleaned = rawCode
    .trim()
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

  if (!cleaned) {
    return { valid: false, normalizedCode: '', error: 'Cheat code cannot be empty.' };
  }

  if (cleaned.length > 2048) {
    return { valid: false, normalizedCode: cleaned, error: 'Cheat code exceeds 2048 character limit.' };
  }

  const lines = cleaned.split('\n');

  switch (format) {
    case 'action-replay':
    case 'gameshark': {
      // Support 8+4/8+8 hex pairs, CodeBreaker, raw ADDR:VAL, and '+'-joined RetroArch multi-line codes
      const segmentPattern = /^[0-9A-Fa-f]{4,8}[\s:-]?[0-9A-Fa-f]{2,8}$/;
      const invalidLine = lines.find((line) => {
        const parts = line.split('+').map((p) => p.trim()).filter(Boolean);
        if (parts.length === 0) return true;
        return parts.some((part) => !segmentPattern.test(part));
      });
      if (invalidLine) {
        return {
          valid: false,
          normalizedCode: cleaned,
          error: 'Expected hex pairs like 0202450C 000003E7 or multi-line codes joined with +.',
        };
      }
      const normalized = lines
        .map((line) =>
          line
            .split('+')
            .map((part) => {
              const trimmed = part.trim();
              if (/^[0-9A-Fa-f]{8}[\s:-]?[0-9A-Fa-f]{4,8}$/.test(trimmed)) {
                const hex = trimmed.replace(/[\s:-]/g, '').toUpperCase();
                return `${hex.slice(0, 8)} ${hex.slice(8)}`;
              }
              return trimmed.replace(/[\s-]+/g, ':').toUpperCase();
            })
            .join('+')
        )
        .join('\n');
      return { valid: true, normalizedCode: normalized };
    }
    case 'cwcheat': {
      const pattern = /^_L\s+0x[0-9A-Fa-f]{8}\s+0x[0-9A-Fa-f]{8}$/i;
      const invalidLine = lines.find((line) => !pattern.test(line));
      if (invalidLine) {
        return {
          valid: false,
          normalizedCode: cleaned,
          error: 'CWCheat lines must match _L 0x20000000 0x00000063.',
        };
      }
      return { valid: true, normalizedCode: lines.map((l) => l.replace(/\s+/g, ' ')).join('\n') };
    }
    case 'game-genie': {
      // Accept SNES/Genesis XXXX-XXXX, NES 6/8-char letters (with or without hyphen), or Game Gear/GB XXX-XXX-XXX
      const pattern = /^[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}$|^[A-Za-z]{6,8}$|^[0-9A-Fa-f]{3}-[0-9A-Fa-f]{3}-[0-9A-Fa-f]{3}$/;
      const invalidLine = lines.find((line) => {
        const parts = line.split('+').map((p) => p.trim()).filter(Boolean);
        return parts.length === 0 || parts.some((p) => !pattern.test(p));
      });
      if (invalidLine) {
        return {
          valid: false,
          normalizedCode: cleaned,
          error: 'Game Genie codes must look like 7E00-01FF, SXIOPO, or 00F-12A-E69.',
        };
      }
      return { valid: true, normalizedCode: lines.map((l) => l.toUpperCase()).join('\n') };
    }
    default:
      return { valid: false, normalizedCode: cleaned, error: 'Unsupported cheat code format.' };
  }
}

export function validateSavePayload(input: {
  romHash?: unknown;
  romTitle?: unknown;
  systemId?: unknown;
  slotNumber?: unknown;
  saveType?: unknown;
  byteSize?: unknown;
  checksum?: unknown;
}): SaveValidationResult {
  const errors: string[] = [];

  if (typeof input.romHash !== 'string' || !/^[a-fA-F0-9_-]{8,128}$/.test(input.romHash)) {
    errors.push('romHash must be an 8-128 character hex or alphanumeric identifier.');
  }
  if (typeof input.romTitle !== 'string' || input.romTitle.trim().length < 1 || input.romTitle.length > 160) {
    errors.push('romTitle must be between 1 and 160 characters.');
  }
  if (typeof input.systemId !== 'string' || !VALID_SYSTEM_IDS.has(input.systemId)) {
    errors.push('systemId is not a supported console core.');
  }
  if (
    typeof input.slotNumber !== 'number' ||
    !Number.isInteger(input.slotNumber) ||
    input.slotNumber < 0 ||
    input.slotNumber > 9
  ) {
    errors.push('slotNumber must be an integer between 0 and 9.');
  }
  if (input.saveType !== 'sram' && input.saveType !== 'state' && input.saveType !== 'autosave') {
    errors.push('saveType must be sram, state, or autosave.');
  }
  if (
    typeof input.byteSize !== 'number' ||
    !Number.isFinite(input.byteSize) ||
    input.byteSize < 0 ||
    input.byteSize > 67108864
  ) {
    errors.push('byteSize must be between 0 and 64 MB.');
  }
  if (typeof input.checksum !== 'string' || !/^[a-fA-F0-9]{8,128}$/.test(input.checksum)) {
    errors.push('checksum must be a valid hex digest.');
  }

  return { valid: errors.length === 0, errors };
}

export function resolveSaveConflict(
  local: SaveSlotRecord | null,
  remote: SaveSlotRecord | null
): { winner: SaveSlotRecord | null; source: 'local' | 'remote' | 'identical' | 'none' } {
  if (!local && !remote) return { winner: null, source: 'none' };
  if (local && !remote) return { winner: local, source: 'local' };
  if (!local && remote) return { winner: remote, source: 'remote' };

  const a = local!;
  const b = remote!;

  if (a.checksum === b.checksum) {
    return { winner: { ...a, syncStatus: 'synced' }, source: 'identical' };
  }

  const localTs = Date.parse(a.updatedAt) || 0;
  const remoteTs = Date.parse(b.updatedAt) || 0;

  if (remoteTs > localTs) {
    return { winner: { ...b, syncStatus: 'synced' }, source: 'remote' };
  }
  return { winner: a, source: 'local' };
}

export function computeFastChecksum(data: string | Uint8Array): string {
  let h1 = 0xdeadbeef ^ 0x9e3779b9;
  let h2 = 0x41c6ce57 ^ 0x85ebca6b;

  const len = data.length;
  for (let i = 0; i < len; i++) {
    const ch = typeof data === 'string' ? data.charCodeAt(i) : data[i];
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
