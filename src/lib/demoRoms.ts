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

export async function loadAndImportDemoCartridge(
  demo: DemoCartridgeDefinition
): Promise<RomEntry> {
  const response = await fetch(demo.url, { cache: 'force-cache' });
  if (!response.ok) {
    throw new Error(`Could not load demo cartridge (${response.status})`);
  }
  const buffer = await response.arrayBuffer();
  return importRomBuffer({
    filename: demo.filename,
    buffer,
    titleOverride: demo.title,
    isDemoCartridge: true,
  });
}
