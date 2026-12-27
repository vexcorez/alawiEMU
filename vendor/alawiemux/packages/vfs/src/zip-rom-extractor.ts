import { extractZipEntryBytes, readZipDirectory, type ZipEntryHeader } from './zip-archive';

const CONSOLE_ROM_EXTENSIONS = new Set([
  '.nes',
  '.unf',
  '.fds',
  '.sfc',
  '.smc',
  '.fig',
  '.swc',
  '.gb',
  '.gbc',
  '.gba',
  '.vb',
  '.vboy',
  '.z64',
  '.n64',
  '.v64',
  '.nds',
  '.dsi',
  '.3ds',
  '.cci',
  '.cxi',
  '.min',
  '.mgw',
  '.sms',
  '.sg',
  '.md',
  '.gen',
  '.smd',
  '.gg',
  '.32x',
  '.pce',
  '.sgx',
  '.ngp',
  '.ngc',
  '.ws',
  '.wsc',
  '.a26',
  '.a52',
  '.a78',
  '.lnx',
  '.j64',
  '.jag',
  '.col',
  '.cv',
  '.d64',
  '.prg',
  '.crt',
  '.mx1',
  '.mx2',
  '.tzx',
  '.tap',
  '.z80',
  '.sna',
  '.tic',
  '.wasm',
  '.w4',
  '.chd',
  '.pbp',
  '.iso',
  '.cso',
  '.img',
  '.bin',
  '.cue',
  '.m3u',
]);

const DOS_ARCHIVE_EXTENSIONS = new Set(['.exe', '.com', '.bat', '.dosz']);
const DISC_SHEET_EXTENSIONS = new Set(['.m3u', '.cue']);
const DISC_IMAGE_EXTENSIONS = new Set(['.chd', '.pbp', '.iso', '.cso', '.bin', '.img', '.mdf']);
const UNAMBIGUOUS_CONSOLE_EXTS = new Set([
  '.nes',
  '.unf',
  '.fds',
  '.sfc',
  '.smc',
  '.fig',
  '.swc',
  '.gb',
  '.gbc',
  '.gba',
  '.vb',
  '.vboy',
  '.z64',
  '.n64',
  '.v64',
  '.nds',
  '.dsi',
  '.3ds',
  '.cci',
  '.cxi',
  '.md',
  '.gen',
  '.smd',
  '.sms',
  '.gg',
  '.32x',
  '.pce',
  '.ngp',
  '.ws',
  '.wsc',
  '.cso',
  '.pbp',
  '.chd',
  '.iso',
]);

export interface ExtractedZipRom {
  readonly fileName: string;
  readonly bytes: Uint8Array;
}

export interface ExtractedZipArchive {
  readonly primary: ExtractedZipRom;
  readonly companions: readonly ExtractedZipRom[];
}

interface RomCandidate {
  readonly header: ZipEntryHeader;
  readonly ext: string;
}

function getExt(name: string): string {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot < 0 ? '' : lower.slice(dot);
}

async function extractCandidate(
  zipBytes: Uint8Array,
  candidate: RomCandidate
): Promise<ExtractedZipRom | null> {
  const bytes = await extractZipEntryBytes(zipBytes, candidate.header);
  return bytes !== null ? { fileName: candidate.header.baseName, bytes } : null;
}

/**
 * Inspects a ZIP archive for either a single console ROM or a multi-file optical
 * disc set (.cue/.m3u + companion .bin/.img tracks). Returns null for arcade MAME ZIPs.
 */
export async function extractRomArchiveFromZip(
  zipBytes: Uint8Array
): Promise<ExtractedZipArchive | null> {
  const entries = readZipDirectory(zipBytes);
  if (entries === null) return null;

  const candidates: RomCandidate[] = [];
  for (const header of entries) {
    const ext = getExt(header.baseName);
    if (
      !header.fullName.endsWith('/') &&
      !header.baseName.startsWith('.') &&
      CONSOLE_ROM_EXTENSIONS.has(ext)
    ) {
      candidates.push({ header, ext });
    }
  }

  if (candidates.length === 0) return null;

  if (candidates.length === 1) {
    const only = candidates[0];
    if (only === undefined || DISC_SHEET_EXTENSIONS.has(only.ext)) return null;
    // Do NOT extract small standalone .bin files (likely arcade chip dumps in MAME/CPS/Neo Geo zips)
    if (only.ext === '.bin' && only.header.uncompressedSize <= 2 * 1024 * 1024) return null;
    const primary = await extractCandidate(zipBytes, only);
    return primary !== null ? { primary, companions: [] } : null;
  }

  const sheet =
    candidates.find((c) => c.ext === '.m3u') ?? candidates.find((c) => c.ext === '.cue');
  const discTracks = candidates.filter((c) => DISC_IMAGE_EXTENSIONS.has(c.ext));

  if (sheet !== undefined && discTracks.length > 0) {
    const primarySheet = await extractCandidate(zipBytes, sheet);
    if (primarySheet === null) return null;
    const companions: ExtractedZipRom[] = [];
    for (const track of discTracks) {
      const extractedTrack = await extractCandidate(zipBytes, track);
      if (extractedTrack !== null) companions.push(extractedTrack);
    }
    if (companions.length === 0) return null;
    return { primary: primarySheet, companions };
  }

  const largeDisc = discTracks
    .filter((c) => c.header.uncompressedSize > 2 * 1024 * 1024)
    .sort((a, b) => b.header.uncompressedSize - a.header.uncompressedSize)[0];
  if (largeDisc !== undefined) {
    const primary = await extractCandidate(zipBytes, largeDisc);
    return primary !== null ? { primary, companions: [] } : null;
  }

  const consoleCandidates = candidates
    .filter((c) => UNAMBIGUOUS_CONSOLE_EXTS.has(c.ext))
    .sort((a, b) => b.header.uncompressedSize - a.header.uncompressedSize);
  if (consoleCandidates.length > 0 && consoleCandidates[0] !== undefined) {
    const primary = await extractCandidate(zipBytes, consoleCandidates[0]);
    return primary !== null ? { primary, companions: [] } : null;
  }

  return null;
}

/**
 * Inspects a ZIP archive that was NOT unpacked as a single console ROM and returns
 * 'dos' if it contains DOS executables (.exe/.com/.bat/.dosz), or null otherwise
 * (leaving arcade MAME/CPS/Neo Geo ROM sets intact).
 */
export function detectZipArchiveSystem(zipBytes: Uint8Array): 'dos' | null {
  const entries = readZipDirectory(zipBytes);
  if (entries === null) return null;
  for (const header of entries) {
    if (header.fullName.endsWith('/') || header.baseName.startsWith('.')) continue;
    const ext = getExt(header.baseName);
    if (DOS_ARCHIVE_EXTENSIONS.has(ext)) {
      return 'dos';
    }
  }
  return null;
}

export async function extractRomFromZip(zipBytes: Uint8Array): Promise<ExtractedZipRom | null> {
  const archive = await extractRomArchiveFromZip(zipBytes);
  return archive !== null ? archive.primary : null;
}
