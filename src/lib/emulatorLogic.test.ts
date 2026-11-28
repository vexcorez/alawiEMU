import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectRomSystem,
  validateCheatCode,
  validateSavePayload,
  resolveSaveConflict,
  getPerformancePresetConfig,
  computeFastChecksum,
  formatByteSize,
  type SaveSlotRecord,
} from './emulatorLogic';

test('detectRomSystem identifies iNES, N64, GBA, NDS, and 3DS headers from magic bytes', () => {
  const nesHeader = new Uint8Array(32);
  nesHeader.set([0x4e, 0x45, 0x53, 0x1a], 0);
  const nes = detectRomSystem('mystery.bin', nesHeader);
  assert.equal(nes.systemId, 'nes');
  assert.equal(nes.headerValid, true);

  const gbaHeader = new Uint8Array(0xc0);
  gbaHeader.set([0x24, 0xff, 0xae, 0x51], 0x04);
  const titleBytes = Array.from('METROID ZERO').map((c) => c.charCodeAt(0));
  gbaHeader.set(titleBytes, 0xa0);
  const gba = detectRomSystem('test.gba', gbaHeader);
  assert.equal(gba.systemId, 'gba');
  assert.equal(gba.detectedTitle, 'METROID ZERO');
  assert.equal(gba.headerValid, true);

  const n64Header = new Uint8Array(64);
  n64Header.set([0x80, 0x37, 0x12, 0x40], 0);
  const n64 = detectRomSystem('kart.z64', n64Header);
  assert.equal(n64.systemId, 'n64');
  assert.equal(n64.headerValid, true);

  const dsHeader = new Uint8Array(0xd0);
  dsHeader.set([0x24, 0xff, 0xae, 0x51], 0xc0);
  dsHeader.set(Array.from('CHRONO DS').map((c) => c.charCodeAt(0)), 0x00);
  const nds = detectRomSystem('chrono.nds', dsHeader);
  assert.equal(nds.systemId, 'nds');
  assert.equal(nds.detectedTitle, 'CHRONO DS');

  const header3ds = new Uint8Array(0x110);
  header3ds.set(Array.from('NCSD').map((c) => c.charCodeAt(0)), 0x100);
  const ds3 = detectRomSystem('zelda.3ds', header3ds);
  assert.equal(ds3.systemId, '3ds');
  assert.equal(ds3.headerValid, true);
});

test('validateCheatCode accepts valid Action Replay, CWCheat, and Game Genie codes and rejects malformed ones', () => {
  const ar = validateCheatCode('action-replay', '0202450c:000003e7');
  assert.equal(ar.valid, true);
  assert.equal(ar.normalizedCode, '0202450C 000003E7');

  const badAr = validateCheatCode('action-replay', 'not-a-hex-code');
  assert.equal(badAr.valid, false);

  const cw = validateCheatCode('cwcheat', '_L 0x20001234 0x000000FF');
  assert.equal(cw.valid, true);

  const gg = validateCheatCode('game-genie', '7e00-01ff');
  assert.equal(gg.valid, true);
  assert.equal(gg.normalizedCode, '7E00-01FF');
});

test('validateSavePayload enforces schema limits and blocks invalid inputs', () => {
  const ok = validateSavePayload({
    romHash: 'a1b2c3d4e5f60718',
    romTitle: 'Metroid Zero Mission',
    systemId: 'gba',
    slotNumber: 1,
    saveType: 'state',
    byteSize: 4096,
    checksum: '0123456789abcdef',
  });
  assert.equal(ok.valid, true);

  const bad = validateSavePayload({
    romHash: '!!bad!!',
    romTitle: '',
    systemId: 'unknown',
    slotNumber: 99,
    saveType: 'invalid',
    byteSize: 999999999,
    checksum: 'xyz',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.length >= 5);
});

test('resolveSaveConflict selects newer timestamp and detects identical checksums', () => {
  const base: SaveSlotRecord = {
    id: 'save-1',
    romHash: 'a1b2c3d4e5f60718',
    romTitle: 'Advance Wars',
    systemId: 'gba',
    slotNumber: 1,
    saveType: 'state',
    payloadBase64: 'AAAA',
    byteSize: 4,
    checksum: '1111222233334444',
    deviceLabel: 'Laptop',
    updatedAt: '2026-11-28T10:00:00.000Z',
    syncStatus: 'local',
  };

  const newerRemote: SaveSlotRecord = {
    ...base,
    checksum: '9999888877776666',
    deviceLabel: 'iPhone',
    updatedAt: '2026-11-28T12:00:00.000Z',
    syncStatus: 'synced',
  };

  const res = resolveSaveConflict(base, newerRemote);
  assert.equal(res.source, 'remote');
  assert.equal(res.winner?.deviceLabel, 'iPhone');

  const same = resolveSaveConflict(base, { ...base, syncStatus: 'synced' });
  assert.equal(same.source, 'identical');
  assert.equal(same.winner?.syncStatus, 'synced');
});

test('getPerformancePresetConfig protects low-end hardware', () => {
  const low = getPerformancePresetConfig('low-end');
  assert.equal(low.renderScale, 1);
  assert.ok(low.frameSkip >= 1);
  assert.equal(low.rewindEnabled, false);

  const crisp = getPerformancePresetConfig('crisp');
  assert.equal(crisp.renderScale, 2);
  assert.equal(crisp.frameSkip, 0);
  assert.equal(crisp.rewindEnabled, true);
});

test('computeFastChecksum and formatByteSize are deterministic', () => {
  const c1 = computeFastChecksum('alawiemu-save-payload');
  const c2 = computeFastChecksum('alawiemu-save-payload');
  assert.equal(c1, c2);
  assert.equal(c1.length, 16);
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(2048), '2.0 KB');
  assert.equal(formatByteSize(2 * 1024 * 1024), '2.00 MB');
});
