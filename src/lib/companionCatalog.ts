import type {
  CompanionBackgroundId,
  CompanionHatId,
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

export const COMPANION_VARIANTS: CosmeticItem<CompanionVariantId>[] = [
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

export function getCompanionDialogue(mood: CompanionMood, context?: string): string {
  if (context && context.trim().length > 0) return context;
  switch (mood) {
    case 'welcome':
      return 'Cartridge pins clean! Ready to pick up where you left off?';
    case 'excited':
      return 'New cartridge detected! I cached the header and set up your save slot.';
    case 'celebrating':
      return 'Achievement unlocked! Your retro shelf keeps getting cooler.';
    case 'encouraging':
      return 'Good to see you back! Your saves are safe and waiting.';
    case 'sleeping':
      return 'Zzz... keeping your battery SRAM warm while you rest.';
    case 'playing':
      return 'Steady 60fps. Enjoy the run!';
    case 'idle':
    default:
      return 'Hanging out in the corner. Tap me anytime to customize my gear.';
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
