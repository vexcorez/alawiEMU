import { importRomBuffer, type RomEntry } from './localDb';
import type { SystemId } from './systems';

export interface DemoCartridgeDefinition {
  id: string;
  filename: string;
  url: string;
  title: string;
  subtitle: string;
  systemId: SystemId;
  romHash: string;
  controlsHint: string;
  accentHex: string;
}

export const DEMO_CARTRIDGES: DemoCartridgeDefinition[] = [
  {
    id: 'demo-rex-archive',
    filename: 'rex_archive_demo.gb',
    url: '/demo-roms/rex_archive_demo.gb',
    title: 'Rex Archive (Homebrew)',
    subtitle: 'Public-domain DMG cartridge with battery SRAM save test & interactive tile scrolling.',
    systemId: 'gb',
    romHash: '6306ec84c2d4dbc550a54c287a31f240',
    controlsHint: 'D-Pad to pan field • A to cycle DMG palette • Saves position to battery SRAM',
    accentHex: '#7C9A7A',
  },
  {
    id: 'demo-crt-pulse',
    filename: 'crt_pulse_demo.gb',
    url: '/demo-roms/crt_pulse_demo.gb',
    title: 'CRT Pulse Test (Homebrew)',
    subtitle: 'High-contrast 8-bit phosphor & shader calibration cartridge for instant core verification.',
    systemId: 'gb',
    romHash: '8e4aa65aeb1bc03f601a59e881126f04',
    controlsHint: 'D-Pad to steer scan grid • A to invert phosphor palette • Test CRT shaders & Rewind',
    accentHex: '#D4441F',
  },
];

// Authentic 48-byte Game Boy Nintendo boot logo bitmap (0x0104..0x0133)
const DMG_LOGO_BYTES = [
  0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b,
  0x03, 0x73, 0x00, 0x83, 0x00, 0x0c, 0x00, 0x0d,
  0x00, 0x08, 0x11, 0x1f, 0x88, 0x89, 0x00, 0x0e,
  0xdc, 0xcc, 0x6e, 0xe6, 0xdd, 0xdd, 0xd9, 0x99,
  0xbb, 0xbb, 0x67, 0x63, 0x6e, 0x0e, 0xec, 0xcc,
  0xdd, 0xdc, 0x99, 0x9f, 0xbb, 0xb9, 0x33, 0x3e,
];

/**
 * Generates a valid, bootable 32 KB DMG Game Boy homebrew test ROM so demo
 * cartridges always launch in Gambatte even when static /demo-roms files are absent.
 */
export function buildSyntheticDemoGbRom(variant: 'rex' | 'crt'): ArrayBuffer {
  const rom = new Uint8Array(0x8000);
  // Entry point at 0x0100: DI; JP 0x0150
  rom[0x0100] = 0x00; // NOP
  rom[0x0101] = 0xc3; // JP
  rom[0x0102] = 0x50;
  rom[0x0103] = 0x01;

  // Nintendo logo bitmap at 0x0104
  rom.set(DMG_LOGO_BYTES, 0x0104);

  // ASCII cartridge title at 0x0134 (max 15 chars)
  const title = variant === 'rex' ? 'REX ARCHIVE' : 'CRT PULSE TEST';
  for (let i = 0; i < title.length; i += 1) {
    rom[0x0134 + i] = title.charCodeAt(i);
  }

  // Cartridge metadata: MBC1+RAM+BATTERY (0x03), 32KB ROM (0x00), 8KB SRAM (0x02)
  rom[0x0147] = 0x03;
  rom[0x0148] = 0x00;
  rom[0x0149] = 0x02;

  // Valid header complement checksum at 0x014D
  let headerChecksum = 0;
  for (let i = 0x0134; i <= 0x014c; i += 1) {
    headerChecksum = (headerChecksum - rom[i] - 1) & 0xff;
  }
  rom[0x014d] = headerChecksum;

  // Minimal safe DMG program at 0x0150:
  // Wait for VBlank, fill tile #1 (0x8010) with alternating stripe/grid pattern,
  // fill BG map (0x9800) with checkerboard/scan pattern, set BGP palette,
  // read D-pad/A to scroll SCX/SCY & cycle palette, persist state to SRAM 0xA000.
  const prog: number[] = [
    // 0150: DI
    0xf3,
    // 0151: LD SP, 0xFFFE
    0x31, 0xfe, 0xff,
    // 0154: Enable SRAM (LD A, 0x0A; LD (0x0000), A)
    0x3e, 0x0a, 0xea, 0x00, 0x00,
    // 0159: Wait for VBlank (LY >= 144) before turning off LCD
    0xf0, 0x44, 0xfe, 0x90, 0x38, 0xfa,
    // 015F: Turn off LCD (LD A, 0x00; LDH (0x40), A)
    0xaf, 0xe0, 0x40,
    // 0162: Write tile #1 pattern (16 bytes at 0x8010)
    0x21, 0x10, 0x80,
    0x06, 0x08, // B = 8 rows
    0x3e, variant === 'rex' ? 0xaa : 0xff, // C/pattern byte A
    0x4f,
    0x3e, variant === 'rex' ? 0x55 : 0x00, // D/pattern byte B
    0x57,
    // 016C: tile loop
    0x79, 0x22, 0x7a, 0x22,
    0x79, 0x2f, 0x4f,
    0x7a, 0x2f, 0x57,
    0x05, 0x20, 0xf3,
    // 0179: Write tile #2 solid block (16 bytes at 0x8020)
    0x21, 0x20, 0x80,
    0x06, 0x10,
    0x3e, variant === 'rex' ? 0x66 : 0xc3,
    // 0180:
    0x22, 0x05, 0x20, 0xfc,
    // 0184: Fill BG tilemap 0x9800..0x9BFF (1024 bytes) with alternating tiles
    0x21, 0x00, 0x98,
    0x01, 0x00, 0x04, // BC = 1024
    // 018A: map loop
    0x7d, 0xe6, 0x01, 0x3c, 0x22,
    0x0b, 0x78, 0xb1, 0x20, 0xf6,
    // 0194: Set BGP = 0xE4 (classic DMG 4-shade) or 0x1B (inverted CRT)
    0x3e, variant === 'rex' ? 0xe4 : 0x1b,
    0xe0, 0x47,
    // 0198: Set LCDC = 0x91 (LCD on, BG on, tile data 0x8000)
    0x3e, 0x91, 0xe0, 0x40,
    // 019C: Initialize SCX/SCY counters in HRAM (0xFF80=X, 0xFF81=Y, 0xFF82=BGP)
    0xaf, 0xe0, 0x80, 0xe0, 0x81,
    0x3e, variant === 'rex' ? 0xe4 : 0x1b, 0xe0, 0x82,
    // 01A6: Main loop - wait for VBlank
    0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa,
    // 01AC: Read D-pad (P14 low -> 0x20)
    0x3e, 0x20, 0xe0, 0x00, 0xf0, 0x00, 0xf0, 0x00,
    0x47, // B = joypad (active low: bit0=R,1=L,2=U,3=D)
    // Right?
    0xcb, 0x40, 0x20, 0x05, 0xf0, 0x80, 0x3c, 0xe0, 0x80,
    // Left?
    0xcb, 0x48, 0x20, 0x05, 0xf0, 0x80, 0x3d, 0xe0, 0x80,
    // Up?
    0xcb, 0x50, 0x20, 0x05, 0xf0, 0x81, 0x3d, 0xe0, 0x81,
    // Down?
    0xcb, 0x58, 0x20, 0x05, 0xf0, 0x81, 0x3c, 0xe0, 0x81,
    // Gentle drift if no button pressed (increment SCX every 4th frame)
    0xf0, 0x83, 0x3c, 0xe0, 0x83, 0xe6, 0x03, 0x20, 0x05,
    0xf0, 0x80, 0x3c, 0xe0, 0x80,
    // Apply SCX / SCY & save to SRAM 0xA000
    0xf0, 0x80, 0xe0, 0x43, 0xea, 0x00, 0xa0,
    0xf0, 0x81, 0xe0, 0x42, 0xea, 0x01, 0xa0,
    // Wait until LY leaves 144 (avoid multi-trigger per frame)
    0xf0, 0x44, 0xfe, 0x90, 0x28, 0xfa,
    // Loop back to 0x01A5
    0xc3, 0xa5, 0x01,
  ];
  rom.set(prog, 0x0150);

  // Global 16-bit ROM checksum at 0x014E..0x014F
  let globalSum = 0;
  for (let i = 0; i < rom.length; i += 1) {
    if (i === 0x014e || i === 0x014f) continue;
    globalSum = (globalSum + rom[i]) & 0xffff;
  }
  rom[0x014e] = (globalSum >> 8) & 0xff;
  rom[0x014f] = globalSum & 0xff;

  return rom.buffer;
}

export async function loadAndImportDemoCartridge(
  demo: DemoCartridgeDefinition
): Promise<RomEntry> {
  let buffer: ArrayBuffer | null = null;
  try {
    const response = await fetch(demo.url, { cache: 'force-cache' });
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    // Never import SPA HTML fallback pages as a ROM binary
    if (response.ok && !contentType.includes('text/html')) {
      const candidate = await response.arrayBuffer();
      if (candidate.byteLength >= 0x150) {
        const view = new Uint8Array(candidate);
        const hasLogo =
          view[0x0104] === 0xce &&
          view[0x0105] === 0xed &&
          view[0x0106] === 0x66 &&
          view[0x0107] === 0x66;
        if (hasLogo) {
          buffer = candidate;
        }
      }
    }
  } catch {
    // Fall through to built-in valid DMG test cartridge
  }

  if (!buffer) {
    buffer = buildSyntheticDemoGbRom(demo.id === 'demo-crt-pulse' ? 'crt' : 'rex');
  }

  return importRomBuffer({
    filename: demo.filename,
    buffer,
    titleOverride: demo.title,
    isDemoCartridge: true,
  });
}
