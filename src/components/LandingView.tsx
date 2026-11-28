import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Cloud,
  FolderOpen,
  HardDriveUpload,
  Info,
  Lock,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import type { PlatformUser } from '../lib/platformTypes';
import { SYSTEM_LIST } from '../lib/systems';
import { MascotImage } from './MascotImage';
import { RevealBlock, TactileButton } from './MotionPrimitives';

const HERO_MASCOT_SRC = '/src/assets/images/mascot_dino_hero_1795895126827.jpg';

interface LandingViewProps {
  romsCount: number;
  savesCount: number;
  achievementsCount: number;
  totalAchievements: number;
  user: PlatformUser | null;
  onNavigate: (path: string) => void;
  onTriggerRomUpload: () => void;
  onDropFiles: (files: FileList) => void;
}

export const LandingView: React.FC<LandingViewProps> = ({
  romsCount,
  savesCount,
  achievementsCount,
  totalAchievements,
  user,
  onNavigate,
  onTriggerRomUpload,
  onDropFiles,
}) => {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFiles(e.dataTransfer.files);
    }
  };

  return (
    <div>
      {/* High-Contrast Asymmetric Hero (12 columns, items-stretch, zero mock data) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-16 lg:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <RevealBlock className="lg:col-span-7 flex flex-col justify-between">
            <div className="space-y-6">
              <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400 tracking-wide">
                Your games. Your progress. Your people. Everywhere.
              </p>

              <h1
                className="font-display font-bold tracking-tight text-[#141518] dark:text-[#F4F4F5] leading-[1.06]"
                style={{ fontSize: 'clamp(2.35rem, 4.4vw, 3.85rem)' }}
              >
                Your personal retro-gaming home, synced across every screen.
              </h1>

              <p className="text-base sm:text-lg text-neutral-600 dark:text-neutral-300 max-w-xl leading-relaxed">
                Play your DS, PSP, GBA, SNES, N64, and PS1 cartridge backups directly in the browser—complete with alawiEMU Cloud Sync, versioned save backups, achievements, playtime stats, and a retro-gaming community.
              </p>

              {/* Single Dominant Primary CTA + Clear Secondary Action */}
              <div className="pt-2 flex flex-wrap items-center gap-4">
                {user ? (
                  <>
                    <TactileButton
                      type="button"
                      onClick={onTriggerRomUpload}
                      className="inline-flex items-center gap-2.5 px-6 py-3 min-h-[48px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <HardDriveUpload className="w-4 h-4 shrink-0" />
                      <span>Load a ROM</span>
                    </TactileButton>
                    <button
                      type="button"
                      onClick={() => onNavigate('/library')}
                      className="inline-flex items-center gap-2 px-5 py-3 min-h-[48px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:bg-neutral-200/70 dark:hover:bg-[#191B1F] text-[#141518] dark:text-[#F4F4F5] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Open My Library</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </>
                ) : (
                  <>
                    <TactileButton
                      type="button"
                      onClick={() => onNavigate('/signup')}
                      className="inline-flex items-center gap-2.5 px-6 py-3 min-h-[48px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <span>Create Free Account</span>
                    </TactileButton>
                    <button
                      type="button"
                      onClick={() => onNavigate('/community')}
                      className="inline-flex items-center gap-2 px-5 py-3 min-h-[48px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:bg-neutral-200/70 dark:hover:bg-[#191B1F] text-[#141518] dark:text-[#F4F4F5] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Explore Community</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Real Factual Platform Strip */}
            <dl className="mt-10 pt-6 border-t border-neutral-200 dark:border-[#24272E] grid grid-cols-2 sm:grid-cols-4 gap-6">
              <div>
                <dt className="text-xs text-neutral-500 dark:text-neutral-400">Console Systems</dt>
                <dd className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums">
                  {SYSTEM_LIST.length}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-500 dark:text-neutral-400">Your Cartridges</dt>
                <dd className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums">
                  {romsCount}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-500 dark:text-neutral-400">Cloud Saves</dt>
                <dd className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums">
                  {savesCount}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-500 dark:text-neutral-400">Achievements</dt>
                <dd className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums">
                  {achievementsCount}/{totalAchievements}
                </dd>
              </div>
            </dl>
          </RevealBlock>

          {/* Hero Visual: Stitched Plush Dinosaur Mascot */}
          <RevealBlock delay={0.08} className="lg:col-span-5 flex">
            <figure className="w-full rounded-xl overflow-hidden border border-neutral-200 dark:border-[#2B2F36] bg-[#141619] flex flex-col">
              <div className="relative flex-1 min-h-[280px] sm:min-h-[340px]">
                <MascotImage
                  src={HERO_MASCOT_SRC}
                  alt="alawiEMU plush sage-green dinosaur mascot holding a matte dark-charcoal handheld console with a vermilion orange game cartridge"
                  className="w-full h-full object-cover"
                  priority
                />
              </div>
              <figcaption className="px-4 py-3 bg-[#191B1F] border-t border-[#2B2F36] flex items-center justify-between gap-4 text-xs text-neutral-400">
                <span>alawiEMU Cartridge Keeper</span>
                <span className="font-mono tabular-nums text-neutral-500">PWA · Offline Ready</span>
              </figcaption>
            </figure>
          </RevealBlock>
        </div>

        {/* Full-Width ROM Cartridge Dropzone (Account-gated before playback) */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`mt-10 rounded-xl border transition-colors p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 ${
            isDragging
              ? 'border-[#D4441F] bg-[#D4441F]/10'
              : 'border-neutral-300 dark:border-[#2B2F36] bg-[#ECECE8] dark:bg-[#191B1F]'
          }`}
        >
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-lg bg-white dark:bg-[#21242A] border border-neutral-200 dark:border-[#2B2F36] flex items-center justify-center shrink-0 text-[#D4441F] dark:text-[#FF7A52]">
              {user ? <HardDriveUpload className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#141518] dark:text-[#F4F4F5]">
                {user
                  ? 'Drop a ROM cartridge anywhere here to launch'
                  : 'Sign up for instant cartridge playback & Cloud Save Vault'}
              </h2>
              <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                {user ? (
                  <>
                    Accepts <span className="font-mono text-xs">.nds .gba .iso .cso .sfc .nes .n64 .gb .gbc .md .3ds</span>—cached locally for offline play and synced privately to your alawiEMU Cloud Vault.
                  </>
                ) : (
                  'An alawiEMU account is required before playing so your ROM library, playtime, achievements, and save backups sync privately across devices. No email verification wait.'
                )}
              </p>
            </div>
          </div>

          <TactileButton
            type="button"
            onClick={onTriggerRomUpload}
            className="px-4 py-2.5 min-h-[44px] rounded-lg border border-neutral-400 dark:border-[#3A3F4A] bg-white dark:bg-[#21242A] hover:border-[#D4441F] text-sm font-medium text-[#141518] dark:text-[#F4F4F5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {user ? 'Choose ROM File' : 'Sign Up to Load ROM'}
          </TactileButton>
        </div>
      </section>

      {/* Asymmetric Ecosystem Workspaces Grid (No 3-column Bento clone) */}
      <section className="border-t border-neutral-200 dark:border-[#24272E]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            <div className="md:col-span-7 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-mono text-neutral-500 dark:text-neutral-400">
                  <FolderOpen className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52]" />
                  <span>Personal Library & Cloud Save Vault</span>
                </div>
                <h2 className="font-display text-2xl font-bold tracking-tight">
                  Organize your cartridges, custom covers & save history
                </h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-lg leading-relaxed">
                  {romsCount === 0
                    ? 'Build custom collections, track completion status, write personal reviews, and protect every named save state with automatic version backups.'
                    : `You currently have ${romsCount} cached cartridge${romsCount === 1 ? '' : 's'} and ${savesCount} save slot${savesCount === 1 ? '' : 's'} ready to resume.`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-neutral-200 dark:border-[#24272E]">
                <button
                  type="button"
                  onClick={() => onNavigate('/library')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D4441F] dark:text-[#FF7A52] hover:underline cursor-pointer"
                >
                  <span>Go to Library</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <span className="text-neutral-400 dark:text-neutral-600" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigate('/saves')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-700 dark:text-neutral-300 hover:text-[#141518] dark:hover:text-white cursor-pointer"
                >
                  <Cloud className="w-4 h-4 text-[#7C9A7A]" />
                  <span>Cloud Save Vault</span>
                </button>
              </div>
            </div>

            <div className="md:col-span-5 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-mono text-neutral-500 dark:text-neutral-400">
                  <Users className="w-4 h-4 text-[#7C9A7A]" />
                  <span>Social Community</span>
                </div>
                <h2 className="font-display text-2xl font-bold tracking-tight">
                  Follow players & share game cards
                </h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  See what players are playing right now, follow friends by @username, share metadata-only game cards, and celebrate achievements together.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-neutral-200 dark:border-[#24272E]">
                <button
                  type="button"
                  onClick={() => onNavigate('/community')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D4441F] dark:text-[#FF7A52] hover:underline cursor-pointer"
                >
                  <span>Open Community</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <span className="text-neutral-400 dark:text-neutral-600" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigate('/explore')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-700 dark:text-neutral-300 hover:text-[#141518] dark:hover:text-white cursor-pointer"
                >
                  <span>Explore Players</span>
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            <div className="md:col-span-5 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-mono text-neutral-500 dark:text-neutral-400">
                  <Trophy className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52]" />
                  <span>Achievements & Pixel Companion</span>
                </div>
                <h2 className="font-display text-2xl font-bold tracking-tight">
                  Earn milestones & customize your dino
                </h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Unlock 34 achievements—including hidden secrets—to earn pixel hats, palettes, poses, and retro backdrops for your dinosaur companion.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-neutral-200 dark:border-[#24272E]">
                <button
                  type="button"
                  onClick={() => onNavigate('/achievements')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D4441F] dark:text-[#FF7A52] hover:underline cursor-pointer"
                >
                  <span>View Achievements</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <span className="text-neutral-400 dark:text-neutral-600" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigate('/companion')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-700 dark:text-neutral-300 hover:text-[#141518] dark:hover:text-white cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[#7C9A7A]" />
                  <span>Companion Studio</span>
                </button>
              </div>
            </div>

            <div className="md:col-span-7 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-mono text-neutral-500 dark:text-neutral-400">
                  <BarChart3 className="w-4 h-4 text-[#7C9A7A]" />
                  <span>Stats, Annual Recap & Hardware Profiles</span>
                </div>
                <h2 className="font-display text-2xl font-bold tracking-tight">
                  Track real playtime & tune for any device
                </h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Inspect your console distribution, 12-week play calendar, exportable Year in Play recap card, and low-end hardware presets built to keep budget phones and laptops cool.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-neutral-200 dark:border-[#24272E]">
                <button
                  type="button"
                  onClick={() => onNavigate('/stats')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D4441F] dark:text-[#FF7A52] hover:underline cursor-pointer"
                >
                  <span>Open Gaming Stats</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <span className="text-neutral-400 dark:text-neutral-600" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigate('/how-it-works')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-700 dark:text-neutral-300 hover:text-[#141518] dark:hover:text-white cursor-pointer"
                >
                  <Info className="w-4 h-4 text-[#7C9A7A]" />
                  <span>How alawiEMU Works</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
