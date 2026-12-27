import type { AlawiEMUx } from '@alawiemux/sdk';
import type { SystemId } from './systems.ts';

export interface BiosCatalogEntry {
  readonly systemId: SystemId;
  readonly filename: string;
  readonly label: string;
  readonly required: boolean;
  readonly expectedSha256?: string;
}

export interface StoredBiosRecord {
  readonly filename: string;
  readonly bytes: ArrayBuffer;
  readonly byteSize: number;
  readonly sha256: string;
  readonly verified: boolean;
  readonly systemId: SystemId | null;
  readonly uploadedAt: string;
}

export const BIOS_CATALOG: readonly BiosCatalogEntry[] = [
  { systemId: 'psx', filename: 'scph5501.bin', label: 'PlayStation (US) BIOS', required: false, expectedSha256: '11052b6499e466bbf0a709b1f9cb6834a9418e66680387912451e971cf8a1fef' },
  { systemId: 'segacd', filename: 'bios_CD_U.bin', label: 'Sega CD (US) BIOS', required: true, expectedSha256: '2ea250c0798033a188c07a0f8f0f9f7b7a00b89c802f7044a75e8a645a9e919d' },
  { systemId: 'segacd', filename: 'bios_CD_E.bin', label: 'Mega-CD (EU) BIOS', required: false },
  { systemId: 'segacd', filename: 'bios_CD_J.bin', label: 'Mega-CD (JP) BIOS', required: false },
  { systemId: 'saturn', filename: 'saturn_bios.bin', label: 'Sega Saturn BIOS', required: false, expectedSha256: '96e106f740ab448cf89f0dd49dfbac7fe5391cb6bd6e14ad5e3061c13330266f' },
  { systemId: '3do', filename: 'panafz1.bin', label: '3DO Panasonic FZ-1 BIOS', required: true, expectedSha256: 'c20f9e7d626f73e235c2559560542c3c09d6e4c83090a151b8d4745184140d09' },
  { systemId: 'pcfx', filename: 'pcfx.rom', label: 'NEC PC-FX BIOS', required: true, expectedSha256: '4b43429a1b963d7f0473164d145c301c794647a387544767754f2d4982834242' },
  { systemId: 'pce', filename: 'syscard3.pce', label: 'PC Engine CD System Card 3', required: false, expectedSha256: '6d219c6c60187f68148d7261797e0d2e89d20697a8618229d5e8801511b40d66' },
  { systemId: 'nes', filename: 'disksys.rom', label: 'Famicom Disk System BIOS', required: false, expectedSha256: '99c18490ed9002d9c6d999b9d8d15be5c051bdfa7cc7e73318053c9a994b0178' },
  { systemId: 'gb', filename: 'gb_bios.bin', label: 'Game Boy Boot ROM', required: false, expectedSha256: 'cf053eccb4ccafff9e67339d4e78e98dce7d1ed59be819d2a1ba2232c6fce1c7' },
  { systemId: 'gbc', filename: 'gbc_bios.bin', label: 'Game Boy Color Boot ROM', required: false, expectedSha256: 'b4f2e416a35eef52cba161b159c7c8523a92594facb924b3ede0d722867c50c7' },
  { systemId: 'gba', filename: 'gba_bios.bin', label: 'Game Boy Advance BIOS', required: false, expectedSha256: 'fd2547724b505f487e6dcb29ec2ecff3af35a841a77ab2e85fd87350abd36570' },
  { systemId: 'nds', filename: 'bios7.bin', label: 'Nintendo DS ARM7 BIOS', required: false, expectedSha256: '6d4f495f5b0b6e4406e8405cb646421d9c6c6756f73e9e4c8f103d4090524f3c' },
  { systemId: 'nds', filename: 'bios9.bin', label: 'Nintendo DS ARM9 BIOS', required: false, expectedSha256: '4087b7561f6831018e58d214b5b334f448e37b4f77746d4c772f611c72f92382' },
  { systemId: 'nds', filename: 'firmware.bin', label: 'Nintendo DS Firmware', required: false },
  { systemId: 'a5200', filename: '5200.rom', label: 'Atari 5200 OS ROM', required: true, expectedSha256: '281f20ea4320404ec820fb7ec0693b3847b54a830244681c0472185c5165d673' },
  { systemId: 'lynx', filename: 'lynxboot.img', label: 'Atari Lynx Boot ROM', required: true, expectedSha256: '116354494391243a987789d7923892d4745184140d096d110f340e741c24322e' },
  { systemId: 'coleco', filename: 'colecovision.rom', label: 'ColecoVision BIOS', required: true, expectedSha256: '2c66f5911e5b42b8ebe113403548eee75051621d26e488022d2c3a43197f8a1e' },
  { systemId: 'arcade_neogeo', filename: 'neogeo.zip', label: 'Neo Geo MVS/AES BIOS', required: true },
  { systemId: 'amiga', filename: 'kick34005.A500', label: 'Amiga Kickstart 1.3 ROM', required: true },
];

const BIOS_DB_NAME = 'alawiemu_bios_v1';
const BIOS_DB_VERSION = 1;
const STORE_NAME = 'bios_files';

function openBiosDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(BIOS_DB_NAME, BIOS_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'filename' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

export function matchBiosCatalogEntry(
  filename: string,
  sha256?: string
): BiosCatalogEntry | null {
  if (sha256) {
    const byHash = BIOS_CATALOG.find(
      (entry) => entry.expectedSha256 && entry.expectedSha256.toLowerCase() === sha256.toLowerCase()
    );
    if (byHash) return byHash;
  }
  const lower = filename.trim().toLowerCase();
  return BIOS_CATALOG.find((entry) => entry.filename.toLowerCase() === lower) ?? null;
}

export async function listStoredBios(): Promise<StoredBiosRecord[]> {
  try {
    const db = await openBiosDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredBiosRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveBiosFile(
  file: File,
  filenameOverride?: string
): Promise<StoredBiosRecord> {
  const bytes = await file.arrayBuffer();
  const sha256 = await computeSha256Hex(bytes);
  const rawName = (filenameOverride || file.name).split(/[/\\]/).pop() || file.name;
  const matched = matchBiosCatalogEntry(rawName, sha256);
  const canonicalName = matched?.filename || rawName;
  const verified = Boolean(
    matched?.expectedSha256 && sha256.toLowerCase() === matched.expectedSha256.toLowerCase()
  );

  const record: StoredBiosRecord = {
    filename: canonicalName,
    bytes,
    byteSize: bytes.byteLength,
    sha256,
    verified,
    systemId: matched?.systemId ?? null,
    uploadedAt: new Date().toISOString(),
  };

  const db = await openBiosDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return record;
}

export async function deleteBiosFile(filename: string): Promise<void> {
  try {
    const db = await openBiosDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(filename);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore delete failure
  }
}

export async function mountAllStoredBios(engine: AlawiEMUx): Promise<StoredBiosRecord[]> {
  const stored = await listStoredBios();
  for (const entry of stored) {
    const matched = matchBiosCatalogEntry(entry.filename, entry.sha256);
    engine.mountBios(entry.filename, new Uint8Array(entry.bytes), matched?.expectedSha256);
  }
  return stored;
}

export function getBiosStatusForSystem(
  systemId: SystemId,
  storedBios: readonly StoredBiosRecord[]
): {
  status: 'verified' | 'mounted' | 'optional-hle' | 'required-missing';
  label: string;
  requiredMissing: BiosCatalogEntry[];
} {
  const relevant = BIOS_CATALOG.filter((b) => b.systemId === systemId);
  if (relevant.length === 0) {
    return { status: 'optional-hle', label: 'HLE Built-In', requiredMissing: [] };
  }
  const storedNames = new Set(storedBios.map((s) => s.filename.toLowerCase()));
  const mounted = relevant.filter((b) => storedNames.has(b.filename.toLowerCase()));
  const requiredMissing = relevant.filter(
    (b) => b.required && !storedNames.has(b.filename.toLowerCase())
  );

  if (requiredMissing.length > 0) {
    return {
      status: 'required-missing',
      label: `BIOS Required (${requiredMissing[0]!.filename})`,
      requiredMissing,
    };
  }
  if (mounted.length > 0) {
    const anyVerified = mounted.some((b) =>
      storedBios.find((s) => s.filename.toLowerCase() === b.filename.toLowerCase())?.verified
    );
    return {
      status: anyVerified ? 'verified' : 'mounted',
      label: anyVerified ? 'Verified BIOS Mounted' : 'Custom BIOS Mounted',
      requiredMissing: [],
    };
  }
  return { status: 'optional-hle', label: 'HLE Active (Optional BIOS)', requiredMissing: [] };
}
