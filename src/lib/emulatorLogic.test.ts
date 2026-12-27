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
import {
  buildEjsRetroArchCfg,
  isRetroArchLoadFailureLog,
  validateAndPrepareDiscImage,
} from '../../vendor/alawiemux/packages/runtime/src/ejs-runtime-bridge';
import { readPokemonPartyFromHeap } from '../../vendor/alawiemux/packages/plugins/soullink/src/index';
import { DEFAULT_AUTO_SAVE_PREFS, resolveAutoSaveEnabled } from './autoSavePrefs';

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

test('detectRomSystem identifies Sega Genesis, PS1 ISO/BIN, and PSP UMD headers', () => {
  const mdHeader = new Uint8Array(0x160);
  mdHeader.set(Array.from('SEGA').map((c) => c.charCodeAt(0)), 0x100);
  mdHeader.set(Array.from('SONIC THE HEDGEHOG').map((c) => c.charCodeAt(0)), 0x120);
  const md = detectRomSystem('unknown.rom', mdHeader);
  assert.equal(md.systemId, 'md');
  assert.equal(md.headerValid, true);

  const ps1Iso = new Uint8Array(0x8050);
  ps1Iso.set(Array.from('CD001').map((c) => c.charCodeAt(0)), 0x8001);
  ps1Iso.set(Array.from('PLAYSTATION').map((c) => c.charCodeAt(0)), 0x8008);
  ps1Iso.set(Array.from('CRASHTEAM').map((c) => c.charCodeAt(0)), 0x8028);
  const ps1 = detectRomSystem('disc.iso', ps1Iso);
  assert.equal(ps1.systemId, 'psx');
  assert.equal(ps1.headerValid, true);

  const pspIso = new Uint8Array(0x8050);
  pspIso.set(Array.from('CD001').map((c) => c.charCodeAt(0)), 0x8001);
  pspIso.set(Array.from('PSP GAME').map((c) => c.charCodeAt(0)), 0x8008);
  const psp = detectRomSystem('umd.iso', pspIso);
  assert.equal(psp.systemId, 'psp');
  assert.equal(psp.headerValid, true);

  const rawBin = new Uint8Array(32);
  rawBin.set([0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00], 0);
  const binRes = detectRomSystem('track01.bin', rawBin);
  assert.equal(binRes.systemId, 'psx');
  assert.equal(binRes.headerValid, true);
});

test('validateAndPrepareDiscImage enforces canonical extensions and rewrites CUE companion names', () => {
  const gbaPrepared = validateAndPrepareDiscImage(
    'Pokemon Emerald (USA) [v1.1].rom',
    new Uint8Array([1, 2, 3, 4]),
    'gba'
  );
  assert.equal(gbaPrepared.entryPath, '/roms/Pokemon_Emerald_USA_v1.1.gba');

  const cueSheet = 'FILE "Cool Game (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n';
  const ps1Prepared = validateAndPrepareDiscImage(
    'Cool Game (USA).cue',
    new TextEncoder().encode(cueSheet),
    'ps1',
    [{ fileName: 'Cool Game (Track 1).bin', bytes: new Uint8Array(32) }]
  );
  assert.equal(ps1Prepared.entryPath, '/roms/Cool_Game_USA.cue');
  assert.equal(ps1Prepared.files[1]?.path, '/roms/Cool_Game_Track_1.bin');
  assert.match(String(ps1Prepared.files[0]?.data), /FILE "Cool_Game_Track_1\.bin" BINARY/);
});

test('buildEjsRetroArchCfg and isRetroArchLoadFailureLog block dummy-core RGUI fallback', () => {
  const cfg = buildEjsRetroArchCfg(false, true);
  assert.match(cfg, /load_dummy_on_core_shutdown = false/);
  assert.match(cfg, /input_exit_emulator = "nul"/);
  assert.match(cfg, /input_menu_toggle = "nul"/);
  assert.match(cfg, /audio_resampler = "cc"/);
  const n64Cfg = buildEjsRetroArchCfg(false, true, 'n64');
  assert.match(n64Cfg, /rewind_enable = false/);

  assert.equal(isRetroArchLoadFailureLog('[INFO] No content, starting dummy core.'), true);
  assert.equal(isRetroArchLoadFailureLog('[ERROR] Failed to load content'), true);
  assert.equal(isRetroArchLoadFailureLog('[INFO] Content ran smoothly'), false);
});

test('readPokemonPartyFromHeap decodes XOR-encrypted Gen 3 party and Gen 1/2 WRAM', () => {
  // Gen 3 Emerald EWRAM offset 0x0244EC with permutation pid % 24 = 8 -> Growth at block 2
  const gbaRam = new Uint8Array(0x40000);
  const off = 0x0244ec;
  const pid = 8;
  const otId = 0x12345678;
  const key = (pid ^ otId) >>> 0;
  // Write PID & OTID
  new DataView(gbaRam.buffer).setUint32(off, pid, true);
  new DataView(gbaRam.buffer).setUint32(off + 4, otId, true);
  // Growth substructure is at block 2 (off + 32 + 2 * 12 = off + 56)
  // Internal Gen 3 species 277 = National Dex 252 (Treecko)
  const internalTreecko = 277;
  new DataView(gbaRam.buffer).setUint32(off + 56, (internalTreecko ^ key) >>> 0, true);
  gbaRam[off + 84] = 12; // level
  new DataView(gbaRam.buffer).setUint16(off + 86, 31, true); // HP
  new DataView(gbaRam.buffer).setUint16(off + 88, 36, true); // Max HP

  const gen3Party = readPokemonPartyFromHeap(gbaRam, 'gba', [0x0244ec], 100);
  assert.equal(gen3Party.length, 1);
  assert.equal(gen3Party[0]?.speciesId, 252);
  assert.equal(gen3Party[0]?.level, 12);
  assert.equal(gen3Party[0]?.hp, 31);
  assert.equal(gen3Party[0]?.maxHp, 36);

  // Gen 1 GB WRAM offset 0x116b (Pikachu #25, Lv 18, 42/50 HP)
  const gbRam = new Uint8Array(0x8000);
  const gboff = 0x116b;
  gbRam[gboff] = 25;
  gbRam[gboff + 1] = 0;
  gbRam[gboff + 2] = 42;
  gbRam[gboff + 33] = 18;
  gbRam[gboff + 34] = 0;
  gbRam[gboff + 35] = 50;
  const gen1Party = readPokemonPartyFromHeap(gbRam, 'gb', [0x116b], 44);
  assert.equal(gen1Party[0]?.speciesId, 25);
  assert.equal(gen1Party[0]?.level, 18);
  assert.equal(gen1Party[0]?.hp, 42);
  assert.equal(gen1Party[0]?.maxHp, 50);

  // Gen 2 GBC WRAM offset 0x1cdf (Typhlosion #157, Lv 36, 95/112 HP)
  const gbcRam = new Uint8Array(0x8000);
  const gbcoff = 0x1cdf;
  gbcRam[gbcoff] = 157;
  gbcRam[gbcoff + 31] = 36;
  gbcRam[gbcoff + 34] = 0;
  gbcRam[gbcoff + 35] = 95;
  gbcRam[gbcoff + 36] = 0;
  gbcRam[gbcoff + 37] = 112;
  const gen2Party = readPokemonPartyFromHeap(gbcRam, 'gbc', [0x1cdf], 48);
  assert.equal(gen2Party[0]?.speciesId, 157);
  assert.equal(gen2Party[0]?.level, 36);
  assert.equal(gen2Party[0]?.hp, 95);
  assert.equal(gen2Party[0]?.maxHp, 112);
});

test('detectRomSystem recognizes expanded 42-system extensions and headers', () => {
  const lynxHeader = new Uint8Array(64);
  lynxHeader.set(Array.from('LYNX').map((c) => c.charCodeAt(0)), 0);
  assert.equal(detectRomSystem('checkered.lnx', lynxHeader).systemId, 'lynx');

  const smsHeader = new Uint8Array(0x8000);
  smsHeader.set(Array.from('TMR SEGA').map((c) => c.charCodeAt(0)), 0x7ff0);
  assert.equal(detectRomSystem('alex.sms', smsHeader).systemId, 'sms');
  assert.equal(detectRomSystem('sonic.gg', smsHeader).systemId, 'gg');

  const header32x = new Uint8Array(0x200);
  header32x.set(Array.from('SEGA 32X').map((c) => c.charCodeAt(0)), 0x100);
  assert.equal(detectRomSystem('chaotix.32x', header32x).systemId, 'sega32x');

  assert.equal(detectRomSystem('bonk.pce', new Uint8Array(64)).systemId, 'pce');
  assert.equal(detectRomSystem('metal.ngp', new Uint8Array(64)).systemId, 'ngp');
  assert.equal(detectRomSystem('klonoa.wsc', new Uint8Array(64)).systemId, 'wswan');
  assert.equal(detectRomSystem('combat.a26', new Uint8Array(64)).systemId, 'a2600');
  assert.equal(detectRomSystem('ninjago.a78', new Uint8Array(64)).systemId, 'a7800');

  // Sega CD, Sega Saturn, 3DO, PC-FX magic bytes must NOT be misrouted as PS1
  const segacdHeader = new Uint8Array(0x40);
  segacdHeader.set(Array.from('SEGADISC').map((c) => c.charCodeAt(0)), 0x10);
  assert.equal(detectRomSystem('sonic_cd.bin', segacdHeader).systemId, 'segacd');

  const saturnHeader = new Uint8Array(0x80);
  saturnHeader.set(Array.from('SEGA SEGASATURN').map((c) => c.charCodeAt(0)), 0x10);
  assert.equal(detectRomSystem('nights.iso', saturnHeader).systemId, 'saturn');

  const tdoHeader = new Uint8Array(0x40);
  tdoHeader.set([0x01, 0x5a, 0x5a, 0x5a, 0x5a, 0x5a, 0x01], 0x00);
  assert.equal(detectRomSystem('roadrash.iso', tdoHeader).systemId, '3do');

  // Multi-line '+'-joined RetroArch cheat codes & GB Game Genie format
  assert.equal(validateCheatCode('action-replay', '0202450C:03E7+02024510:03E7').valid, true);
  assert.equal(validateCheatCode('game-genie', '00F-12A-E69').valid, true);
});

test('resolveAutoSaveEnabled respects global and per-game overrides', () => {
  const globalOn = { ...DEFAULT_AUTO_SAVE_PREFS, enabled: true, perGame: { 'abc123': 'off' as const } };
  assert.equal(resolveAutoSaveEnabled(globalOn, 'other'), true);
  assert.equal(resolveAutoSaveEnabled(globalOn, 'ABC123'), false);

  const globalOff = { ...DEFAULT_AUTO_SAVE_PREFS, enabled: false, perGame: { 'def456': 'on' as const } };
  assert.equal(resolveAutoSaveEnabled(globalOff, 'other'), false);
  assert.equal(resolveAutoSaveEnabled(globalOff, 'def456'), true);
});
