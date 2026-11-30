import React from 'react';
import { motion } from 'motion/react';
import {
  FolderOpen,
  Home,
  Moon,
  Sun,
  User as UserIcon,
  Users,
} from 'lucide-react';
import type { PlatformUser } from '../lib/platformTypes';
import { PWAInstallButton, OfflineIndicator } from './PWAInstallButton';
import { SPRING_TACTILE, TactileButton } from './MotionPrimitives';

const BRAND_ICON_SRC = '/assets/aistudio/Gemini_Generated_Image_tgqduztgqduztgqd__1__37be840f.png';

export type AppRoute =
  | 'home'
  | 'library'
  | 'game'
  | 'play'
  | 'saves'
  | 'achievements'
  | 'companion'
  | 'stats'
  | 'community'
  | 'explore'
  | 'party'
  | 'profile'
  | 'settings'
  | 'how-it-works'
  | 'signup'
  | 'login'
  | 'legal'
  | 'not-found';

interface AppShellProps {
  route: AppRoute;
  user: PlatformUser | null;
  onNavigate: (path: string) => void;
  onTriggerRomUpload: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  hideChrome?: boolean;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  route,
  user,
  onNavigate,
  onTriggerRomUpload,
  theme,
  onToggleTheme,
  hideChrome = false,
  children,
}) => {
  const desktopNav = [
    { id: 'library', label: 'Library', path: '/library' },
    { id: 'community', label: 'Community', path: '/community' },
    { id: 'achievements', label: 'Achievements', path: '/achievements' },
    { id: 'stats', label: 'Stats', path: '/stats' },
    { id: 'saves', label: 'Saves', path: '/saves' },
  ] as const;

  const mobileTabs = [
    { id: 'home', label: 'Home', path: '/', Icon: Home },
    { id: 'library', label: 'Library', path: '/library', Icon: FolderOpen },
    { id: 'community', label: 'Community', path: '/community', Icon: Users },
    {
      id: 'profile',
      label: user ? 'Profile' : 'Sign Up',
      path: user ? `/u/${encodeURIComponent(user.username)}` : '/signup',
      Icon: UserIcon,
    },
  ] as const;

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    e.preventDefault();
    onNavigate(path);
  };

  if (hideChrome) {
    return (
      <div className="min-h-screen bg-[#111214] text-[#F4F4F5]">
        {children}
        <OfflineIndicator />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F6F4] dark:bg-[#111214] text-[#141518] dark:text-[#F4F4F5] transition-colors duration-200">
      {/* Strictly 3-Zone Top Bar Contract (Brand | 5 clean links | 1 primary CTA) */}
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-[#F6F6F4]/95 dark:bg-[#111214]/95 border-b border-neutral-200 dark:border-[#24272E]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Brand icon + single-line wordmark */}
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="inline-flex items-center gap-2.5 font-display text-xl font-bold tracking-tight text-[#141518] dark:text-[#F4F4F5] whitespace-nowrap shrink-0"
          >
            <img
              src={BRAND_ICON_SRC}
              alt="alawiEMU mascot"
              className="w-7 h-7 object-contain pixelated shrink-0"
            />
            <span>alawiEMU</span>
          </a>

          {/* Zone 2: 5 concise single-line navigation links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {desktopNav.map((item) => {
              const active =
                (item.id === 'library' && (route === 'library' || route === 'game')) ||
                (item.id === 'community' &&
                  (route === 'community' || route === 'explore' || route === 'profile')) ||
                (item.id === 'achievements' &&
                  (route === 'achievements' || route === 'companion')) ||
                (item.id === 'stats' && route === 'stats') ||
                (item.id === 'saves' && route === 'saves');
              return (
                <a
                  key={item.id}
                  href={item.path}
                  onClick={(e) => handleLinkClick(e, item.path)}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'text-[#141518] dark:text-[#F4F4F5]'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <motion.span
                      layoutId="nav-active-underline"
                      transition={SPRING_TACTILE}
                      className="absolute left-0 right-0 -bottom-0.5 h-0.5 bg-[#D4441F]"
                    />
                  )}
                </a>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action CTA */}
          <div className="flex items-center shrink-0">
            {user ? (
              <TactileButton
                type="button"
                onClick={onTriggerRomUpload}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Load ROM
              </TactileButton>
            ) : (
              <TactileButton
                type="button"
                onClick={() => onNavigate('/signup')}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign Up
              </TactileButton>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 pb-20 md:pb-0">{children}</main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-neutral-200 dark:border-[#24272E] bg-[#ECECE8] dark:bg-[#15171B] pb-20 md:pb-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
            <div className="md:col-span-4 space-y-3">
              <div className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight">
                <img
                  src={BRAND_ICON_SRC}
                  alt="alawiEMU mascot"
                  className="w-6 h-6 object-contain pixelated shrink-0"
                />
                <span>alawiEMU</span>
              </div>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-sm leading-relaxed">
                Your games. Your progress. Your people. Everywhere. Retro-gaming library, offline PWA, Cloud Save Vault, achievements, and community in one home.
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <PWAInstallButton compact />
                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                  className="inline-flex items-center gap-2 px-3 py-1.5 min-h-[36px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-[#21242A] transition-colors cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-3.5 h-3.5" />
                  ) : (
                    <Moon className="w-3.5 h-3.5" />
                  )}
                  <span>{theme === 'dark' ? 'Light Surface' : 'Dark Surface'}</span>
                </button>
              </div>
            </div>

            <div className="md:col-span-2 space-y-2.5 text-sm">
              <div className="font-semibold text-[#141518] dark:text-[#F4F4F5]">Platform</div>
              <ul className="space-y-2 text-neutral-600 dark:text-neutral-400">
                <li>
                  <a href="/library" onClick={(e) => handleLinkClick(e, '/library')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    ROM Library
                  </a>
                </li>
                <li>
                  <a href="/saves" onClick={(e) => handleLinkClick(e, '/saves')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    Cloud Save Vault
                  </a>
                </li>
                <li>
                  <a href="/stats" onClick={(e) => handleLinkClick(e, '/stats')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    Gaming Stats & Recap
                  </a>
                </li>
                <li>
                  <a href="/how-it-works" onClick={(e) => handleLinkClick(e, '/how-it-works')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    How It Works
                  </a>
                </li>
              </ul>
            </div>

            <div className="md:col-span-3 space-y-2.5 text-sm">
              <div className="font-semibold text-[#141518] dark:text-[#F4F4F5]">Community & Personal</div>
              <ul className="space-y-2 text-neutral-600 dark:text-neutral-400">
                <li>
                  <a href="/community" onClick={(e) => handleLinkClick(e, '/community')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    Community Feed
                  </a>
                </li>
                <li>
                  <a href="/explore" onClick={(e) => handleLinkClick(e, '/explore')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    Explore Players
                  </a>
                </li>
                <li>
                  <a href="/achievements" onClick={(e) => handleLinkClick(e, '/achievements')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    Achievements & Milestones
                  </a>
                </li>
                <li>
                  <a href="/companion" onClick={(e) => handleLinkClick(e, '/companion')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    Dino Companion Studio
                  </a>
                </li>
                <li>
                  <a
                    href={user ? '/settings' : '/signup'}
                    onClick={(e) => handleLinkClick(e, user ? '/settings' : '/signup')}
                    className="hover:text-[#141518] dark:hover:text-white transition-colors"
                  >
                    {user ? 'Account & Privacy Settings' : 'Create alawiEMU Account'}
                  </a>
                </li>
              </ul>
            </div>

            <div className="md:col-span-3 space-y-2.5 text-sm">
              <div className="font-semibold text-[#141518] dark:text-[#F4F4F5]">Trust & Compliance</div>
              <ul className="space-y-2 text-neutral-600 dark:text-neutral-400">
                <li>
                  <a href="/legal" onClick={(e) => handleLinkClick(e, '/legal')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    Privacy Policy & Data Ownership
                  </a>
                </li>
                <li>
                  <a href="/legal#rom-policy" onClick={(e) => handleLinkClick(e, '/legal')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    Bring-Your-Own-ROM & DMCA Notice
                  </a>
                </li>
                <li>
                  <a href="/legal#cores" onClick={(e) => handleLinkClick(e, '/legal')} className="hover:text-[#141518] dark:hover:text-white transition-colors">
                    Open-Source Core Licenses
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-neutral-300/70 dark:border-[#24272E] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-neutral-500 dark:text-neutral-500">
            <p>alawiEMU ships zero copyrighted commercial ROMs or BIOS images. Bring your own legally dumped backups.</p>
            <p className="font-mono tabular-nums">© 2026 alawiEMU</p>
          </div>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-[#F6F6F4]/95 dark:bg-[#111214]/95 border-t border-neutral-200 dark:border-[#24272E] pb-safe"
      >
        <div className="grid grid-cols-4 h-full">
          {mobileTabs.map(({ id, label, path, Icon }) => {
            const active =
              route === id ||
              (id === 'library' && route === 'game') ||
              (id === 'community' && route === 'explore') ||
              (id === 'profile' && (route === 'signup' || route === 'login' || route === 'settings'));
            return (
              <button
                key={id}
                type="button"
                onClick={() => onNavigate(path)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'text-[#D4441F] dark:text-[#FF7A52]'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
};
