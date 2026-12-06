import type { SystemId } from './systems.ts';

const SAFE_IMAGE_DATA_PREFIX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Strictly validates user-supplied artwork/cover URLs to prevent XSS
 * (blocks javascript:, data:text/html, data:image/svg+xml, etc.).
 */
export function sanitizeCoverUrl(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Allow safe local app assets (e.g. /demo-roms/cover.png)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.slice(0, 512);
  }

  // Allow safe raster data URLs (cap at 512KB to avoid DB bloat)
  if (trimmed.startsWith('data:')) {
    if (trimmed.length <= 512_000 && SAFE_IMAGE_DATA_PREFIX.test(trimmed)) {
      return trimmed;
    }
    return '';
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 1024);
    }
  } catch {
    return '';
  }
  return '';
}

/**
 * Strips control characters and caps length for plain-text metadata fields.
 */
export function sanitizePlainText(raw: string | null | undefined, maxLen = 200): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Strips No-Intro / Redump / GoodTools filename tags such as (USA), (Europe),
 * (Rev 1), (En,Fr,De), [!], [b1], (v1.1), etc. for crisp display titles.
 */
export function cleanNoIntroTitle(rawFilenameOrTitle: string): string {
  const withoutExt = rawFilenameOrTitle.replace(
    /\.(gb|gbc|gba|nds|nes|sfc|smc|z64|n64|v64|md|gen|smd|bin|cue|chd|iso|pbp|cso|3ds|cci|zip)$/i,
    ''
  );
  const cleaned = withoutExt
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\((?:USA|Europe|Japan|World|En(?:,[A-Za-z]{2})*|Rev\s*[A-Z0-9.]+|v\d+(?:\.\d+)*|Beta\s*\d*|Proto\s*\d*|Demo|Sample|Unl|Virtual Console|SGB Enhanced|GB Compatible|NTSC|PAL|Disc\s*\d+)[^)]*\)/gi,
      ' '
    )
    .replace(/[_]+/g, ' ')
    .replace(/\s*-\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned || withoutExt.trim() || 'Untitled Cartridge';
}

const LIBRETRO_SYSTEM_NAMES: Partial<Record<SystemId, string>> = {
  gb: 'Nintendo - Game Boy',
  gbc: 'Nintendo - Game Boy Color',
  gba: 'Nintendo - Game Boy Advance',
  nds: 'Nintendo - Nintendo DS',
  nes: 'Nintendo - Nintendo Entertainment System',
  snes: 'Nintendo - Super Nintendo Entertainment System',
  n64: 'Nintendo - Nintendo 64',
  md: 'Sega - Mega Drive - Genesis',
  sms: 'Sega - Master System - Mark III',
  gg: 'Sega - Game Gear',
  segacd: 'Sega - Mega-CD - Sega CD',
  sega32x: 'Sega - 32X',
  saturn: 'Sega - Saturn',
  psx: 'Sony - PlayStation',
  psp: 'Sony - PlayStation Portable',
  '3ds': 'Nintendo - Nintendo 3DS',
  pce: 'NEC - PC Engine - TurboGrafx 16',
  ngp: 'SNK - Neo Geo Pocket Color',
  wswan: 'Bandai - WonderSwan Color',
  a2600: 'Atari - 2600',
  a7800: 'Atari - 7800',
  lynx: 'Atari - Lynx',
};

/**
 * Builds an optional Libretro Thumbnail Boxart URL from system + cleaned title.
 * Used strictly as a fallback when the user has not saved custom artwork.
 */
export function getLibretroThumbnailUrl(
  systemId: SystemId,
  title: string,
  regionHint?: string
): string | null {
  const libretroSystem = LIBRETRO_SYSTEM_NAMES[systemId];
  if (!libretroSystem) return null;

  const baseTitle = cleanNoIntroTitle(title)
    .replace(/[&*/:`<>?\\|"]/g, '_')
    .trim();
  if (!baseTitle || baseTitle.length < 2) return null;

  const regionTag =
    regionHint && /japan/i.test(regionHint)
      ? '(Japan)'
      : regionHint && /europe/i.test(regionHint)
        ? '(Europe)'
        : '(USA)';

  const encodedSystem = encodeURIComponent(libretroSystem);
  const encodedGame = encodeURIComponent(`${baseTitle} ${regionTag}.png`);
  return `https://thumbnails.libretro.com/${encodedSystem}/Named_Boxarts/${encodedGame}`;
}
