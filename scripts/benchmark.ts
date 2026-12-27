import { performance } from 'node:perf_hooks';
import {
  computeFastChecksum,
  detectRomSystem,
  validateCheatCode,
} from '../src/lib/emulatorLogic.ts';
import {
  assembleChunks,
  ROM_CHUNK_SIZE_BYTES,
  splitBufferIntoChunks,
} from '../src/lib/cloudRomChunker.ts';
import { normalizeN64RomEndianness } from '../vendor/alawiemux/packages/runtime/src/ejs-runtime-bridge.ts';

interface BenchRow {
  readonly benchmark: string;
  readonly workload: string;
  readonly elapsedMs: number;
  readonly throughput: string;
}

function makeSampleHeaders(): Array<{ name: string; bytes: Uint8Array }> {
  const nes = new Uint8Array(64);
  nes.set([0x4e, 0x45, 0x53, 0x1a], 0);

  const gba = new Uint8Array(0xc0);
  gba.set([0x24, 0xff, 0xae, 0x51], 0x04);
  gba.set(Array.from('EMERALD').map((c) => c.charCodeAt(0)), 0xa0);

  const n64 = new Uint8Array(64);
  n64.set([0x80, 0x37, 0x12, 0x40], 0);

  const nds = new Uint8Array(0xd0);
  nds.set([0x24, 0xff, 0xae, 0x51], 0xc0);

  const segacd = new Uint8Array(0x40);
  segacd.set(Array.from('SEGADISC').map((c) => c.charCodeAt(0)), 0x10);

  const saturn = new Uint8Array(0x80);
  saturn.set(Array.from('SEGA SEGASATURN').map((c) => c.charCodeAt(0)), 0x10);

  const tdo = new Uint8Array(0x40);
  tdo.set([0x01, 0x5a, 0x5a, 0x5a, 0x5a, 0x5a, 0x01], 0);

  const psp = new Uint8Array(0x8050);
  psp.set(Array.from('CD001').map((c) => c.charCodeAt(0)), 0x8001);
  psp.set(Array.from('PSP GAME').map((c) => c.charCodeAt(0)), 0x8008);

  const ps1 = new Uint8Array(0x8050);
  ps1.set(Array.from('CD001').map((c) => c.charCodeAt(0)), 0x8001);
  ps1.set(Array.from('PLAYSTATION').map((c) => c.charCodeAt(0)), 0x8008);

  const snes = new Uint8Array(0x8200);
  snes[0x7fc0 + 0x1c] = 0x34;
  snes[0x7fc0 + 0x1d] = 0x12;
  snes[0x7fc0 + 0x1e] = 0xcb;
  snes[0x7fc0 + 0x1f] = 0xed;

  return [
    { name: 'game.nes', bytes: nes },
    { name: 'game.gba', bytes: gba },
    { name: 'game.z64', bytes: n64 },
    { name: 'game.nds', bytes: nds },
    { name: 'game.bin', bytes: segacd },
    { name: 'game.iso', bytes: saturn },
    { name: 'game.iso', bytes: tdo },
    { name: 'game.iso', bytes: psp },
    { name: 'game.iso', bytes: ps1 },
    { name: 'game.sfc', bytes: snes },
  ];
}

function runBenchmarks(): BenchRow[] {
  const rows: BenchRow[] = [];

  // 1. Magic-byte ROM header detection (10,000 ROMs across 10 systems)
  const samples = makeSampleHeaders();
  const detectIters = 10_000;
  // Warmup
  for (let i = 0; i < 200; i += 1) {
    const s = samples[i % samples.length]!;
    detectRomSystem(s.name, s.bytes);
  }
  const t0 = performance.now();
  for (let i = 0; i < detectIters; i += 1) {
    const s = samples[i % samples.length]!;
    detectRomSystem(s.name, s.bytes);
  }
  const detectMs = performance.now() - t0;
  const perRomUs = (detectMs * 1000) / detectIters;
  const romsPerSec = Math.round((detectIters / detectMs) * 1000);
  rows.push({
    benchmark: 'ROM Header Detection (10 systems)',
    workload: `${detectIters.toLocaleString()} scans`,
    elapsedMs: Number(detectMs.toFixed(2)),
    throughput: `${perRomUs.toFixed(2)} µs/ROM (${romsPerSec.toLocaleString()} ROMs/s)`,
  });

  // 2. N64 .v64 -> .z64 endianness normalization (32 MB)
  const n64Size = 32 * 1024 * 1024;
  const v64Buf = new Uint8Array(n64Size);
  v64Buf[0] = 0x37;
  v64Buf[1] = 0x80;
  v64Buf[2] = 0x40;
  v64Buf[3] = 0x12;
  const t1 = performance.now();
  const normalized = normalizeN64RomEndianness(v64Buf);
  const n64Ms = performance.now() - t1;
  const n64Mbps = (normalized.byteLength / (1024 * 1024)) / (n64Ms / 1000);
  rows.push({
    benchmark: 'N64 Endianness Swap (.v64 → .z64)',
    workload: '32 MB ROM',
    elapsedMs: Number(n64Ms.toFixed(2)),
    throughput: `${n64Mbps.toFixed(0)} MB/s`,
  });

  // 3. Cloud ROM 8 MB chunk split + reassembly (64 MB disc image)
  const discSize = 64 * 1024 * 1024;
  const discBuf = new ArrayBuffer(discSize);
  new Uint8Array(discBuf).fill(0x5a);
  const t2 = performance.now();
  const chunks = splitBufferIntoChunks(discBuf, ROM_CHUNK_SIZE_BYTES);
  const reassembled = assembleChunks(chunks, discSize);
  const chunkMs = performance.now() - t2;
  const chunkMbps = (reassembled.byteLength / (1024 * 1024)) / (chunkMs / 1000);
  rows.push({
    benchmark: '8 MB Chunk Split + Reassembly',
    workload: `64 MB (${chunks.length} chunks)`,
    elapsedMs: Number(chunkMs.toFixed(2)),
    throughput: `${chunkMbps.toFixed(0)} MB/s`,
  });

  // 4. Save-state fast checksum (4 MB state)
  const stateBytes = new Uint8Array(4 * 1024 * 1024);
  for (let i = 0; i < stateBytes.length; i += 64) {
    stateBytes[i] = i & 0xff;
  }
  const t3 = performance.now();
  const digest = computeFastChecksum(stateBytes);
  const hashMs = performance.now() - t3;
  const hashMbps = (stateBytes.byteLength / (1024 * 1024)) / (hashMs / 1000);
  rows.push({
    benchmark: `Save-State Checksum (${digest.slice(0, 8)}…)`,
    workload: '4 MB state',
    elapsedMs: Number(hashMs.toFixed(2)),
    throughput: `${hashMbps.toFixed(0)} MB/s`,
  });

  // 5. Cheat code validation (10,000 validations across formats)
  const cheats: Array<['action-replay' | 'cwcheat' | 'game-genie', string]> = [
    ['action-replay', '0202450C:03E7+02024510:03E7'],
    ['cwcheat', '_L 0x20001234 0x000000FF'],
    ['game-genie', '7E00-01FF'],
    ['game-genie', '00F-12A-E69'],
  ];
  const cheatIters = 10_000;
  const t4 = performance.now();
  for (let i = 0; i < cheatIters; i += 1) {
    const [fmt, code] = cheats[i % cheats.length]!;
    validateCheatCode(fmt, code);
  }
  const cheatMs = performance.now() - t4;
  const cheatsPerSec = Math.round((cheatIters / cheatMs) * 1000);
  rows.push({
    benchmark: 'Multi-Format Cheat Validation',
    workload: `${cheatIters.toLocaleString()} codes`,
    elapsedMs: Number(cheatMs.toFixed(2)),
    throughput: `${cheatsPerSec.toLocaleString()} codes/s`,
  });

  return rows;
}

const results = runBenchmarks();
console.log(`alawiEMU Engine Benchmarks — Node ${process.version} (${process.platform}/${process.arch})`);
console.table(results);
