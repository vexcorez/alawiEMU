import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ROM_CHUNK_SIZE_BYTES,
  USER_CLOUD_ROM_QUOTA_BYTES,
  assembleChunks,
  checkUserQuota,
  runWithConcurrency,
  splitBufferIntoChunks,
} from './cloudRomChunker';
import { normalizeN64RomEndianness } from '../../vendor/alawiemux/packages/runtime/src/ejs-runtime-bridge';

test('splitBufferIntoChunks and assembleChunks round-trip buffers across chunk boundaries', () => {
  const customSize = 1024;
  const totalBytes = 2500;
  const src = new Uint8Array(totalBytes);
  for (let i = 0; i < totalBytes; i += 1) {
    src[i] = (i * 31) & 0xff;
  }

  const chunks = splitBufferIntoChunks(src.buffer, customSize);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0]?.byteLength, 1024);
  assert.equal(chunks[1]?.byteLength, 1024);
  assert.equal(chunks[2]?.byteLength, 452);

  const assembled = new Uint8Array(assembleChunks(chunks, totalBytes));
  assert.deepEqual(assembled, src);
  assert.equal(ROM_CHUNK_SIZE_BYTES, 8 * 1024 * 1024);
});

test('checkUserQuota enforces 250 MB cap and allows one big ROM (>200 MB) overflow until freed', () => {
  const existing = [150 * 1024 * 1024, 60 * 1024 * 1024]; // 210 MB used
  const ok = checkUserQuota(existing, 30 * 1024 * 1024); // +30 MB = 240 MB
  assert.equal(ok.allowed, true);
  assert.equal(ok.quotaBytes, USER_CLOUD_ROM_QUOTA_BYTES);

  const over = checkUserQuota(existing, 50 * 1024 * 1024); // +50 MB = 260 MB (not a big ROM)
  assert.equal(over.allowed, false);
  assert.equal(over.reason, 'exceeds_quota');
  assert.equal(over.remainingBytes, 40 * 1024 * 1024);

  // 4 small ROMs (80 MB total) + 1 big ROM (260 MB) -> ALLOWED
  const fourSmall = [20 * 1024 * 1024, 20 * 1024 * 1024, 20 * 1024 * 1024, 20 * 1024 * 1024];
  const oneBigAllowed = checkUserQuota(fourSmall, 260 * 1024 * 1024);
  assert.equal(oneBigAllowed.allowed, true);
  assert.equal(oneBigAllowed.isIncomingBigRom, true);

  // Now user has 4 small + 1 big (340 MB > 250 MB): adding ANY small or big ROM must be blocked
  const fiveRoms = [...fourSmall, 260 * 1024 * 1024];
  const blockSmall = checkUserQuota(fiveRoms, 2 * 1024 * 1024);
  assert.equal(blockSmall.allowed, false);
  assert.equal(blockSmall.reason, 'over_quota_locked');

  const blockSecondBig = checkUserQuota(fiveRoms, 210 * 1024 * 1024);
  assert.equal(blockSecondBig.allowed, false);
  assert.equal(blockSecondBig.reason, 'big_rom_limit');

  // After removing the big ROM (back to 80 MB), adding small ROMs works again
  const afterDelete = checkUserQuota(fourSmall, 10 * 1024 * 1024);
  assert.equal(afterDelete.allowed, true);
});

test('runWithConcurrency preserves index order and caps active workers', async () => {
  let active = 0;
  let peakActive = 0;
  const items = [10, 20, 30, 40, 50, 60, 70];

  const results = await runWithConcurrency(items, 3, async (val) => {
    active += 1;
    peakActive = Math.max(peakActive, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active -= 1;
    return val * 2;
  });

  assert.ok(peakActive <= 3 && peakActive >= 1);
  assert.deepEqual(results, [20, 40, 60, 80, 100, 120, 140]);
});

test('normalizeN64RomEndianness converts .v64 and .n64 headers to big-endian .z64', () => {
  // .v64 byte-swapped: 37 80 40 12 -> 80 37 12 40
  const v64 = new Uint8Array([0x37, 0x80, 0x40, 0x12, 0xaa, 0xbb, 0xcc, 0xdd]);
  const z64FromV64 = normalizeN64RomEndianness(v64);
  assert.deepEqual(
    Array.from(z64FromV64),
    [0x80, 0x37, 0x12, 0x40, 0xbb, 0xaa, 0xdd, 0xcc]
  );

  // .n64 little-endian: 40 12 37 80 -> 80 37 12 40
  const n64 = new Uint8Array([0x40, 0x12, 0x37, 0x80, 0x11, 0x22, 0x33, 0x44]);
  const z64FromN64 = normalizeN64RomEndianness(n64);
  assert.deepEqual(
    Array.from(z64FromN64),
    [0x80, 0x37, 0x12, 0x40, 0x44, 0x33, 0x22, 0x11]
  );

  // .z64 stays untouched
  const z64 = new Uint8Array([0x80, 0x37, 0x12, 0x40, 0x01, 0x02, 0x03, 0x04]);
  assert.deepEqual(Array.from(normalizeN64RomEndianness(z64)), Array.from(z64));
});
