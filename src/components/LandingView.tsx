import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, FolderOpen, HardDriveUpload, Play, UserPlus } from 'lucide-react';
import type { PerformancePreset } from '../lib/emulatorLogic';
import type { RomEntry } from '../lib/localDb';
import {
  DEFAULT_COMPANION_CONFIG,
  type CompanionConfig,
  type CompanionMood,
  type PlatformUser,
} from '../lib/platformTypes';
import { cleanNoIntroTitle } from '../lib/romSanitizer';
import { formatDurationCompact } from '../lib/statsLogic';
import { CONSOLE_SYSTEMS, SYSTEM_LIST, VENDOR_ORDER, type ConsoleVendor, type SystemId } from '../lib/systems';
import { DinoSprite } from './DinoSprite';
import {
  BouncyCard,
  RevealBlock,
  SPRING_BOUNCY,
  StaggerContainer,
  StaggerItem,
  TactileButton,
} from './MotionPrimitives';
import { AnimatedContent } from './reactbits';

const BRAND_ICON_SRC = '/assets/aistudio/Gemini_Generated_Image_tgqduztgqduztgqd__1__37be840f.png';

const FEATURED_CONSOLES: SystemId[] = ['gba', 'nds', 'n64', 'snes', 'psx', 'nes', 'gbc', 'md', 'psp', 'sms', 'gg', 'arcade_mame'];

interface LandingViewProps {
  romsCount: number;
  savesCount: number;
  achievementsCount: number;
  totalAchievements: number;
  recentRoms?: RomEntry[];
  companionConfig?: CompanionConfig;
  user: PlatformUser | null;
  performancePreset?: PerformancePreset;
  onNavigate: (path: string) => void;
  onLaunchRom?: (rom: RomEntry) => void;
  onOpenOnboarding?: () => void;
  onTriggerRomUpload: () => void;
  onDropFiles: (files: FileList) => void;
}

export const LandingView: React.FC<LandingViewProps> = ({
  romsCount,
  savesCount,
  achievementsCount,
  totalAchievements,
  recentRoms = [],
  companionConfig = DEFAULT_COMPANION_CONFIG,
  user,
  performancePreset = 'balanced',
  onNavigate,
  onLaunchRom,
  onOpenOnboarding,
  onTriggerRomUpload,
  onDropFiles,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [selectedVendor, setSelectedVendor] = useState<ConsoleVendor>('Nintendo');
  const [rexMood, setRexMood] = useState<CompanionMood>('idle');
  const lowEnd = performancePreset === 'low-end';

  const systemsByVendor = useMemo(() => {
    return SYSTEM_LIST.filter((s) => s.vendor === selectedVendor);
  }, [selectedVendor]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => setIsDragging(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFiles(e.dataTransfer.files);
    }
  };

  const pokeRex = () => {
    const moods: CompanionMood[] = ['excited', 'playing', 'celebrating', 'idle'];
    const idx = moods.indexOf(rexMood);
    setRexMood(moods[(idx + 1) % moods.length]);
  };

  // SIGNED-IN VIEW: Calm, focused personal hub (Recent Games + Quick Upload + Shortcuts)
  if (user) {
    const compName = companionConfig.name || 'Rex';
    return (
      <div
        className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 space-y-6"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* Top Bar: Welcome + Quick Add */}
        <div
          className={`bento-tile p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 ${
            isDragging ? '!border-[#F97316] ring-2 ring-[#F97316]/30 bg-[#F97316]/5' : ''
          }`}
        >
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-neutral-100 dark:bg-white/[0.05] border border-neutral-200 dark:border-white/10">
              <img
                src={BRAND_ICON_SRC}
                alt="alawiEMU dino mascot"
                width={20}
                height={20}
                className="w-5 h-5 object-contain pixelated shrink-0"
              />
              <span className="text-xs font-semibold text-[#141518] dark:text-[#F4F4F5]">
                Welcome back, {user.displayName}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#F97316]/15 text-[10px] font-semibold text-[#F97316]">
                Early Beta
              </span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#141518] dark:text-[#F4F4F5]">
              {isDragging ? 'Drop your game file to add it' : 'Ready to pick up where you left off?'}
            </h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              {romsCount} {romsCount === 1 ? 'game' : 'games'} in your library, {savesCount}{' '}
              {savesCount === 1 ? 'save' : 'saves'} synced, and {achievementsCount} of {totalAchievements} trophies unlocked.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <TactileButton
              type="button"
              onClick={onTriggerRomUpload}
              className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] text-sm font-bold cursor-pointer"
            >
              <HardDriveUpload className="w-4 h-4" strokeWidth={1.75} />
              <span>Add Game File</span>
            </TactileButton>
            <button
              type="button"
              onClick={() => onNavigate('/library')}
              className="inline-flex items-center gap-2 px-4 py-3 min-h-[44px] rounded-xl border border-neutral-300 dark:border-white/15 bg-white dark:bg-[#14161C] hover:border-[#22C55E] text-sm font-semibold cursor-pointer"
            >
              <FolderOpen className="w-4 h-4 text-[#22C55E]" strokeWidth={1.75} />
              <span>Open Library</span>
            </button>
          </div>
        </div>

        {/* Continue Playing Section */}
        <section aria-label="Continue playing" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#141518] dark:text-[#F4F4F5]">
              Continue Playing
            </h2>
            {romsCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('/library')}
                className="text-xs font-semibold text-[#F97316] hover:underline cursor-pointer"
              >
                View all games
              </button>
            )}
          </div>

          {recentRoms.length > 0 ? (
            <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {recentRoms.map((rom) => {
                const sys = CONSOLE_SYSTEMS[rom.systemId];
                const title = cleanNoIntroTitle(rom.title);
                return (
                  <StaggerItem key={rom.id}>
                    <BouncyCard className="bento-tile p-4 flex items-center justify-between gap-4 hover:border-[#F97316]/60 transition-colors">
                      <div className="min-w-0 space-y-1">
                        <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-[#F97316]">
                          {sys?.shortName ?? rom.systemId.toUpperCase()}
                        </span>
                        <div className="font-display font-bold text-sm text-[#141518] dark:text-[#F4F4F5] truncate">
                          {title}
                        </div>
                        <div className="text-xs text-neutral-500">
                          Played {formatDurationCompact(rom.playTimeSeconds)}
                        </div>
                      </div>
                      <TactileButton
                        type="button"
                        onClick={() => onLaunchRom?.(rom)}
                        className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#08090B] text-xs font-bold cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Play</span>
                      </TactileButton>
                    </BouncyCard>
                  </StaggerItem>
                );
              })}
            </StaggerContainer>
          ) : (
            <div className="bento-tile p-8 text-center space-y-4">
              <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-md mx-auto">
                Your library is empty right now. Drop any game file onto this page, or boot a free homebrew starter game to try it out.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <TactileButton
                  type="button"
                  onClick={onTriggerRomUpload}
                  className="px-5 py-2.5 rounded-xl bg-[#F97316] text-[#08090B] text-xs font-bold cursor-pointer"
                >
                  Choose a Game File
                </TactileButton>
                {onOpenOnboarding && (
                  <button
                    type="button"
                    onClick={onOpenOnboarding}
                    className="px-4 py-2.5 rounded-xl border border-neutral-300 dark:border-white/15 hover:border-[#22C55E] text-xs font-semibold cursor-pointer"
                  >
                    Try Free Demo Games
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Compact Quick Access Row */}
        <StaggerContainer className="grid grid-cols-2 sm:grid-cols-4 gap-3" delayChildren={0.08}>
          {[
            { label: 'Save Vault', sub: `${savesCount} saves`, path: '/saves' },
            { label: 'Party Room', sub: 'Play with friends', path: '/party' },
            { label: compName, sub: 'Customize your dino', path: '/companion' },
            { label: 'Settings', sub: 'Account & speed', path: '/settings' },
          ].map((tile) => (
            <StaggerItem key={tile.path}>
              <motion.button
                whileHover={{ y: -3, scale: 1.02 }}
                whileTap={{ scale: 0.95 }}
                transition={SPRING_BOUNCY}
                type="button"
                onClick={() => onNavigate(tile.path)}
                className="no-lift w-full bento-tile p-4 text-left hover:border-[#F97316]/60 transition-colors cursor-pointer"
              >
                <div className="font-display font-bold text-sm text-[#141518] dark:text-[#F4F4F5]">
                  {tile.label}
                </div>
                <div className="mt-0.5 text-xs text-neutral-500">{tile.sub}</div>
              </motion.button>
            </StaggerItem>
          ))}
        </StaggerContainer>
      </div>
    );
  }

  // SIGNED-OUT VIEW: Soft, welcoming, plain-English landing screen built to invite signup
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-16 space-y-10">
      <AnimatedContent
        trigger="mount"
        distance={lowEnd ? 0 : 18}
        duration={lowEnd ? 0.01 : 0.45}
        animateOpacity={!lowEnd}
      >
        <section className="bento-tile p-7 sm:p-10 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
          <div className="md:col-span-8 space-y-5">
            <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-neutral-100 dark:bg-white/[0.05] border border-neutral-200 dark:border-white/10">
              <img
                src={BRAND_ICON_SRC}
                alt="alawiEMU dino mascot"
                width={22}
                height={22}
                className="w-[22px] h-[22px] object-contain pixelated shrink-0"
              />
              <span className="text-xs font-semibold text-[#141518] dark:text-[#F4F4F5]">
                alawiEMU
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#F97316]/15 text-[10px] font-semibold text-[#F97316]">
                Early Beta
              </span>
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-[1.1] text-[#141518] dark:text-[#F4F4F5]">
              Your retro games, ready in any browser.
            </h1>

            <p className="text-base text-neutral-600 dark:text-neutral-400 leading-relaxed max-w-xl">
              Bring your own game files, play right away with zero installs, keep your saves in your personal cloud, and share a couch or Pokemon Soul Link run with friends.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <TactileButton
                type="button"
                onClick={() => onNavigate('/signup')}
                className="inline-flex items-center gap-2 px-6 py-3 min-h-[46px] rounded-xl bg-[#F97316] hover:bg-[#FB923C] text-[#08090B] text-sm font-bold cursor-pointer"
              >
                <UserPlus className="w-4 h-4" strokeWidth={1.75} />
                <span>Create Free Account</span>
              </TactileButton>

              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="inline-flex items-center gap-2 px-5 py-3 min-h-[46px] rounded-xl border border-neutral-300 dark:border-white/15 bg-white dark:bg-[#14161C] hover:border-[#22C55E] text-sm font-semibold cursor-pointer"
              >
                <span>Log In</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/how-it-works')}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:text-[#F97316] cursor-pointer"
              >
                <span>How it works</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="md:col-span-4 flex flex-col items-center text-center gap-3 p-5 rounded-2xl bg-neutral-100/70 dark:bg-[#101217] border border-neutral-200 dark:border-white/10">
            <motion.button
              type="button"
              onClick={pokeRex}
              whileHover={{ scale: 1.1, rotate: -4 }}
              whileTap={{ scale: 0.86, rotate: 6 }}
              transition={SPRING_BOUNCY}
              aria-label="Say hi to Rex"
              className="no-lift cursor-pointer"
            >
              <DinoSprite
                config={companionConfig}
                mood={rexMood}
                size={88}
              />
            </motion.button>
            <div className="space-y-1">
              <div className="font-display text-sm font-bold text-[#141518] dark:text-[#F4F4F5]">
                Meet Rex
              </div>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Your retro buddy who celebrates your saves and unlocks hats as you play.
              </p>
            </div>
          </div>
        </section>
      </AnimatedContent>

      {/* Simple 3-Step Story */}
      <StaggerContainer className="grid grid-cols-1 md:grid-cols-3 gap-4" delayChildren={0.08}>
        {[
          {
            step: '01',
            title: 'Drop in your games',
            body: 'Pick your game files from your computer or phone. They automatically open on the right console.',
          },
          {
            step: '02',
            title: 'Keep saves in your cloud',
            body: 'Make an account once and your saves and games follow you between your laptop, tablet, and phone.',
          },
          {
            step: '03',
            title: 'Play with friends',
            body: 'Start a Party Room to watch each other play, pass a controller, or track a Pokemon Soul Link together.',
          },
        ].map((card) => (
          <StaggerItem key={card.step}>
            <BouncyCard className="bento-tile p-6 space-y-2 h-full">
              <span className="text-xs font-bold text-[#F97316] tabular-nums">{card.step}</span>
              <h2 className="font-display text-lg font-bold text-[#141518] dark:text-[#F4F4F5]">
                {card.title}
              </h2>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                {card.body}
              </p>
            </BouncyCard>
          </StaggerItem>
        ))}
      </StaggerContainer>

      {/* Clean Console Browser Showcase (42 Systems) */}
      <section aria-label="Supported consoles" className="bento-tile p-6 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
              {SYSTEM_LIST.length} Consoles Ready in Your Browser
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              From Game Boy and GBA to N64, DS, PlayStation, Sega, Atari, and Arcade classics.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FEATURED_CONSOLES.slice(0, 6).map((id) => (
              <span
                key={id}
                className="px-2.5 py-1 rounded-full bg-neutral-100 dark:bg-[#101217] border border-neutral-200 dark:border-white/10 text-[11px] font-semibold text-neutral-700 dark:text-neutral-300"
              >
                {CONSOLE_SYSTEMS[id].shortName}
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {VENDOR_ORDER.map((vendor) => {
            const active = selectedVendor === vendor;
            return (
              <motion.button
                key={vendor}
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={SPRING_BOUNCY}
                onClick={() => setSelectedVendor(vendor)}
                className={`no-lift relative px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  active
                    ? 'text-[#08090B]'
                    : 'bg-neutral-100 dark:bg-[#101217] text-neutral-600 dark:text-neutral-400 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="landing-vendor-pill"
                    transition={SPRING_BOUNCY}
                    className="absolute inset-0 rounded-lg bg-[#F97316] -z-10"
                  />
                )}
                {vendor}
              </motion.button>
            );
          })}
        </div>

        <RevealBlock key={selectedVendor}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {systemsByVendor.map((sys) => (
              <BouncyCard
                key={sys.id}
                className="rounded-lg bg-neutral-50 dark:bg-[#101217] border border-neutral-200 dark:border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <span className="text-xs font-semibold text-[#141518] dark:text-[#F4F4F5] truncate">
                  {sys.name}
                </span>
                <span className="text-[11px] font-bold text-[#22C55E] shrink-0">
                  {sys.shortName}
                </span>
              </BouncyCard>
            ))}
          </div>
        </RevealBlock>
      </section>
    </div>
  );
};
