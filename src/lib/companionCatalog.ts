import type {
  CompanionBackgroundId,
  CompanionHatId,
  CompanionHeldItemId,
  CompanionMood,
  CompanionPoseId,
  CompanionVariantId,
} from './platformTypes';

export interface CosmeticItem<T extends string> {
  id: T;
  name: string;
  description: string;
  unlockRequirementLabel: string;
  requiredAchievementId?: string;
  requiredUnlockedCount?: number;
}

export interface LoreArchiveEntry {
  id: string;
  codeName: string;
  title: string;
  encryptedPreview: string;
  decryptedBody: string;
  secretHint: string;
  requiredUnlockedCount: number;
  requiredAchievementId?: string;
}

export const COMPANION_HATS: CosmeticItem<CompanionHatId>[] = [
  {
    id: 'none',
    name: 'Classic Bare',
    description: 'Your original pixel companion look.',
    unlockRequirementLabel: 'Unlocked by default',
  },
  {
    id: 'retro-cap',
    name: 'Vermilion Cap',
    description: 'Backwards arcade cap for cartridge runs.',
    unlockRequirementLabel: 'Unlock: Cartridge Inserted (Import 1st ROM)',
    requiredAchievementId: 'first_rom_imported',
  },
  {
    id: 'star-antenna',
    name: 'Cloud Antenna',
    description: 'Tiny pixel transceiver for synced saves.',
    unlockRequirementLabel: 'Unlock: Cloud Vault Active (First Cloud Sync)',
    requiredAchievementId: 'first_cloud_sync',
  },
  {
    id: 'explorer-scarf',
    name: 'Link Scarf',
    description: 'Woven scarf celebrating your community network.',
    unlockRequirementLabel: 'Unlock: Signal Found (Follow 1st Player)',
    requiredAchievementId: 'first_friend_followed',
  },
  {
    id: 'headphones',
    name: 'Chiptune Cans',
    description: 'Studio headphones tuned for 8-bit and 16-bit audio.',
    unlockRequirementLabel: 'Unlock: Press Start (Play 1st Game)',
    requiredAchievementId: 'first_game_played',
  },
  {
    id: 'visor',
    name: 'Hardware Visor',
    description: 'Low-end telemetry visor for console explorers.',
    unlockRequirementLabel: 'Unlock: Shelf Curator (Create 1st Collection)',
    requiredAchievementId: 'first_collection',
  },
  {
    id: 'crown',
    name: 'Credits Crown',
    description: 'Pixel gold crown awarded for finishing a game.',
    unlockRequirementLabel: 'Unlock: Roll Credits (Complete 1st Game)',
    requiredAchievementId: 'first_game_completed',
  },
  {
    id: 'cartridge-charm',
    name: 'Golden Cart Pin',
    description: 'Rare collector emblem for seasoned players.',
    unlockRequirementLabel: 'Unlock any 5 Achievements',
    requiredUnlockedCount: 5,
  },
];

export const COMPANION_HELD_ITEMS: CosmeticItem<CompanionHeldItemId>[] = [
  {
    id: 'handheld',
    name: 'Classic Handheld',
    description: 'Original warm-lit pixel handheld unit.',
    unlockRequirementLabel: 'Unlocked by default',
  },
  {
    id: 'link-cable',
    name: 'Coiled Link Cable',
    description: 'High-speed P2P link cord for couch co-op runs.',
    unlockRequirementLabel: 'Unlocked by default',
  },
  {
    id: 'pokeball-charm',
    name: 'Soul Capsule',
    description: 'Linked capture orb glowing for Nuzlocke partners.',
    unlockRequirementLabel: 'Unlock: Soulbound or 2 Achievements',
    requiredUnlockedCount: 2,
  },
  {
    id: 'hex-wand',
    name: 'Hex Probe',
    description: 'RAM debugger stylus tuned for Game Genie studios.',
    unlockRequirementLabel: 'Unlock: Memory Hacker or 4 Achievements',
    requiredAchievementId: 'memory_hacker',
    requiredUnlockedCount: 4,
  },
  {
    id: 'coffee-mug',
    name: 'Late-Night Mug',
    description: 'Steaming pixel espresso for midnight save scumming.',
    unlockRequirementLabel: 'Unlock: Midnight Backlight or 6 Achievements',
    requiredAchievementId: 'secret_night_owl',
    requiredUnlockedCount: 6,
  },
  {
    id: 'golden-cart',
    name: 'Master Gold Cart',
    description: 'Shimmering championship cartridge relic.',
    unlockRequirementLabel: 'Unlock any 12 Achievements',
    requiredUnlockedCount: 12,
  },
];

export const COMPANION_VARIANTS: CosmeticItem<CompanionVariantId>[] = [
  {
    id: 'dmg-pea',
    name: 'DMG Pea-Soup',
    description: 'Classic 1989 olive-green LCD phosphor starter shell.',
    unlockRequirementLabel: 'Starter colorway',
  },
  {
    id: 'atomic-purple',
    name: 'Atomic Purple',
    description: 'Translucent late-90s handheld collector tint.',
    unlockRequirementLabel: 'Starter colorway',
  },
  {
    id: 'classic-charcoal',
    name: 'Classic Charcoal',
    description: 'Matte studio graphite shell with vermilion cartridge.',
    unlockRequirementLabel: 'Starter colorway',
  },
  {
    id: 'amber-crt',
    name: 'Amber CRT',
    description: 'Warm monochrome amber terminal phosphor finish.',
    unlockRequirementLabel: 'Starter colorway',
  },
  {
    id: 'sage',
    name: 'Classic Sage',
    description: 'Original stitched sage-green plush palette.',
    unlockRequirementLabel: 'Unlocked by default',
  },
  {
    id: 'ember',
    name: 'Vermilion Ember',
    description: 'Warm sunset scales inspired by classic handheld carts.',
    unlockRequirementLabel: 'Unlock any 3 Achievements',
    requiredUnlockedCount: 3,
  },
  {
    id: 'midnight',
    name: 'Midnight Backlight',
    description: 'Cool dusk teal palette for late-night sessions.',
    unlockRequirementLabel: 'Unlock: Identity Etched (Update Profile)',
    requiredAchievementId: 'first_profile_update',
  },
  {
    id: 'golden',
    name: 'Archivist Gold',
    description: 'Legendary shimmering gold pixel finish.',
    unlockRequirementLabel: 'Unlock any 10 Achievements',
    requiredUnlockedCount: 10,
  },
];

export const COMPANION_BACKGROUNDS: CosmeticItem<CompanionBackgroundId>[] = [
  {
    id: 'bench',
    name: 'Charcoal Desk',
    description: 'Matte dark workbench surface.',
    unlockRequirementLabel: 'Unlocked by default',
  },
  {
    id: 'crt-den',
    name: 'CRT Scanline Den',
    description: 'Subtle phosphor scanlines behind your companion.',
    unlockRequirementLabel: 'Unlock: Battery Backed (1st Save)',
    requiredAchievementId: 'first_save_created',
  },
  {
    id: 'shelf',
    name: 'Cartridge Shelf',
    description: 'Pixel-art retro boxes lined up neatly.',
    unlockRequirementLabel: 'Unlock: Cartridge Inserted (Import 1st ROM)',
    requiredAchievementId: 'first_rom_imported',
  },
  {
    id: 'starfield',
    name: 'Pixel Starfield',
    description: 'Quiet 16-bit night sky twinkling softly.',
    unlockRequirementLabel: 'Unlock any 4 Achievements',
    requiredUnlockedCount: 4,
  },
  {
    id: 'arcade',
    name: 'Golden Cabinet',
    description: 'Warm glowing arcade trim for trophy rooms.',
    unlockRequirementLabel: 'Unlock: Roll Credits (Complete 1st Game)',
    requiredAchievementId: 'first_game_completed',
  },
];

export const COMPANION_POSES: CosmeticItem<CompanionPoseId>[] = [
  {
    id: 'smile',
    name: 'Classic Smile',
    description: 'Relaxed handheld companion stance.',
    unlockRequirementLabel: 'Unlocked by default',
  },
  {
    id: 'gamer',
    name: 'Locked In',
    description: 'Focused eyes on the glowing screen.',
    unlockRequirementLabel: 'Unlock: Press Start (Play 1st Game)',
    requiredAchievementId: 'first_game_played',
  },
  {
    id: 'cozy',
    name: 'Cozy Rest',
    description: 'Peaceful idle pose between runs.',
    unlockRequirementLabel: 'Unlock: Welcome to alawiEMU',
    requiredAchievementId: 'welcome_alawiemu',
  },
  {
    id: 'victory',
    name: 'Victory Hop',
    description: 'Celebration pose with raised handheld.',
    unlockRequirementLabel: 'Unlock: Roll Credits (Complete 1st Game)',
    requiredAchievementId: 'first_game_completed',
  },
  {
    id: 'starry',
    name: 'Starry-Eyed',
    description: 'Sparkling eyes for rare discoveries.',
    unlockRequirementLabel: 'Unlock any 6 Achievements',
    requiredUnlockedCount: 6,
  },
];

export const REX_LORE_ENTRIES: LoreArchiveEntry[] = [
  {
    id: 'lore_01_boot',
    codeName: 'LOG-001 // PIN-OUT',
    title: 'First Wake in Sector 0x0100',
    encryptedPreview: '4C 4F 47 2D 30 30 31 :: [LOCKED: BOOT ANY CARTRIDGE]',
    decryptedBody:
      'Rex woke up inside the spare SRAM bank of an unlabelled 1994 dev cartridge. Ever since, he polishes brass pins and mirrors every battery byte before the coin cell can fade.',
    secretHint: 'Whisper in the header: Some players tap an ancient 10-key code on the main dashboard...',
    requiredUnlockedCount: 0,
  },
  {
    id: 'lore_02_vault',
    codeName: 'LOG-002 // BATTERY WATCH',
    title: 'The 6-Second Heartbeat',
    encryptedPreview: '53 52 41 4D 2D 53 59 4E 43 :: [DECRYPTS AT 3 ACHIEVEMENTS]',
    decryptedBody:
      'Every six seconds Rex listens to the cartridge RAM bus. If even a single rupee, badge, or high score flips a bit, he seals a compressed snapshot and rockets it to the cloud vault.',
    secretHint: 'Hint: Keep five automatic save backups in your history to uncover an archivist secret.',
    requiredUnlockedCount: 3,
  },
  {
    id: 'lore_03_link',
    codeName: 'LOG-003 // TWIN THREADS',
    title: 'Why the Link Cable Never Tangled',
    encryptedPreview: '4C 49 4E 4B 2D 50 32 50 :: [DECRYPTS AT 6 ACHIEVEMENTS]',
    decryptedBody:
      'Before direct peer-to-peer relays, two trainers had to sit shoulder to shoulder on the living room carpet. Rex stitched that exact signal into pure WebRTC frames with no middleman and no lag.',
    secretHint: 'Hint: Boot a session between midnight and 5:00 AM to see the phosphor glow differently.',
    requiredUnlockedCount: 6,
  },
  {
    id: 'lore_04_xray',
    codeName: 'LOG-004 // HEX MICROSCOPE',
    title: 'Beneath the Tilemap',
    encryptedPreview: '48 45 41 50 55 38 2D 58 :: [DECRYPTS AT 10 ACHIEVEMENTS]',
    decryptedBody:
      'Every boss bar and secret room is just an unsigned byte waiting in HEAPU8. Rex carries a tiny copper probe so archivists can freeze timers, study memory layouts, and share codes with the shelf.',
    secretHint: 'Hint: Freeze or modify a live RAM address in X-Ray Studio to earn Memory Hacker.',
    requiredUnlockedCount: 10,
  },
  {
    id: 'lore_05_archive',
    codeName: 'LOG-005 // THE CARTRIDGE ARCHIVE',
    title: 'Promise of the Final Save',
    encryptedPreview: '41 52 43 48 49 56 45 2D 58 :: [DECRYPTS AT 16 ACHIEVEMENTS]',
    decryptedBody:
      'Hardware ages, capacitors dry, and plastic yellows, but a verified save state is a time capsule. As long as one cartridge spins up at 60fps, the Archive never goes dark.',
    secretHint: 'Hint: Up, Up, Down, Down, Left, Right, Left, Right, B, A anywhere outside an input box.',
    requiredUnlockedCount: 16,
  },
];

export function isCosmeticUnlocked<T extends string>(
  item: CosmeticItem<T>,
  unlockedAchievementIds: Set<string>
): boolean {
  if (!item.requiredAchievementId && !item.requiredUnlockedCount) return true;
  if (item.requiredAchievementId && unlockedAchievementIds.has(item.requiredAchievementId)) {
    return true;
  }
  if (
    typeof item.requiredUnlockedCount === 'number' &&
    unlockedAchievementIds.size >= item.requiredUnlockedCount
  ) {
    return true;
  }
  return false;
}

export function getCompanionDialogue(mood: CompanionMood, context?: string, rexName = 'Rex'): string {
  if (context && context.trim().length > 0) return context;
  switch (mood) {
    case 'welcome':
      return `${rexName} reporting in: cartridge pins clean! Ready to pick up where you left off?`;
    case 'excited':
      return 'New cartridge detected! I verified the header and primed your cloud save slot.';
    case 'celebrating':
      return 'Achievement unlocked! Another entry decrypted in the Cartridge Archive.';
    case 'encouraging':
      return 'Good to see you back! Your battery saves are intact and waiting.';
    case 'sleeping':
      return 'Zzz... keeping your SRAM cells warm while you take a breather.';
    case 'sweating':
      return 'Whoa, easy on Quick Load! My pixel circuits are sweating over here!';
    case 'playing':
      return 'Locked at 60fps. Enjoy the run!';
    case 'idle':
    default:
      return `${rexName} is watching the shelf. Click me anytime for gear & encrypted lore.`;
  }
}

export const VARIANT_PALETTE: Record<
  CompanionVariantId,
  { body: string; bodyLight: string; bodyDark: string; belly: string; bellyDark: string; cart: string }
> = {
  sage: {
    body: '#558B47',
    bodyLight: '#6DA45D',
    bodyDark: '#3A6330',
    belly: '#D7C49E',
    bellyDark: '#B9A37C',
    cart: '#D4441F',
  },
  'dmg-pea': {
    body: '#6B803A',
    bodyLight: '#8BAC0F',
    bodyDark: '#306230',
    belly: '#C4CFA1',
    bellyDark: '#9BBC0F',
    cart: '#2B3A24',
  },
  'atomic-purple': {
    body: '#6D5B8E',
    bodyLight: '#8B79AD',
    bodyDark: '#473A63',
    belly: '#D9D2E9',
    bellyDark: '#B6A8D1',
    cart: '#D4441F',
  },
  'classic-charcoal': {
    body: '#4A4E57',
    bodyLight: '#656B77',
    bodyDark: '#2C2F36',
    belly: '#D4D6DC',
    bellyDark: '#A8ADB8',
    cart: '#D4441F',
  },
  'amber-crt': {
    body: '#C27A22',
    bodyLight: '#E59A38',
    bodyDark: '#824E10',
    belly: '#F6DFB0',
    bellyDark: '#D8B574',
    cart: '#422B12',
  },
  ember: {
    body: '#C54E2A',
    bodyLight: '#DE6A45',
    bodyDark: '#8F341A',
    belly: '#F0D7B4',
    bellyDark: '#CEB08A',
    cart: '#4C8C5A',
  },
  midnight: {
    body: '#3D7885',
    bodyLight: '#5697A6',
    bodyDark: '#27535D',
    belly: '#C8D8D6',
    bellyDark: '#9EB5B3',
    cart: '#D4441F',
  },
  golden: {
    body: '#C69732',
    bodyLight: '#E2B64F',
    bodyDark: '#8E681B',
    belly: '#F5E7BD',
    bellyDark: '#D6C38E',
    cart: '#D4441F',
  },
};
