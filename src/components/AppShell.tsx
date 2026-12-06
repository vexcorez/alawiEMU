import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import {
  FolderOpen,
  Home,
  Moon,
  Search,
  Sun,
  User as UserIcon,
  Users,
} from 'lucide-react';
import type { PerformancePreset } from '../lib/emulatorLogic';
import type { PlatformUser } from '../lib/platformTypes';
import { FlowPageTransition, SPRING_TACTILE } from './MotionPrimitives';
import { PWAInstallButton, OfflineIndicator } from './PWAInstallButton';
import { CardNav, type CardNavItem } from './reactbits';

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
  onOpenCommandPalette?: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  performancePreset?: PerformancePreset;
  hideChrome?: boolean;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  route,
  user,
  onNavigate,
  onTriggerRomUpload,
  onOpenCommandPalette,
  theme,
  onToggleTheme,
  performancePreset = 'balanced',
  hideChrome = false,
  children,
}) => {
  const mobileTabs = [
    { id: 'home', label: 'Home', path: '/', Icon: Home },
    { id: 'library', label: 'Library', path: '/library', Icon: FolderOpen },
    { id: 'party', label: 'Party', path: '/party', Icon: Users },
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

  const SpaLink = useMemo(() => {
    const Component: React.FC<
      React.AnchorHTMLAttributes<HTMLAnchorElement> & { href?: string }
    > = ({ href = '/', onClick, children: linkChildren, ...rest }) => (
      <a
        href={href}
        {...rest}
        onClick={(e) => {
          onClick?.(e);
          if (
            e.defaultPrevented ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            e.altKey ||
            e.button !== 0
          ) {
            return;
          }
          if (href.startsWith('/')) {
            e.preventDefault();
            onNavigate(href);
          }
        }}
      >
        {linkChildren}
      </a>
    );
    return Component;
  }, [onNavigate]);

  const cardNavItems = useMemo<CardNavItem[]>(() => {
    const isDark = theme === 'dark';
    return [
      {
        label: 'Play & Vault',
        description: 'ROM cartridges, versioned cloud saves & low-end tuning.',
        bgColor: isDark ? '#1E2028' : '#ECECE8',
        textColor: isDark ? '#F4F4F5' : '#141518',
        links: [
          { label: 'ROM Library', href: '/library' },
          { label: 'Cloud Save Vault', href: '/saves' },
          { label: 'How It Works', href: '/how-it-works' },
        ],
      },
      {
        label: 'Multiplayer & Social',
        description: 'Multi-stream couch play, P1–P4 ports & Soul Link runs.',
        bgColor: '#2B1B14',
        textColor: '#FFF7ED',
        links: [
          { label: 'Party Room & Couch Play', href: '/party' },
          { label: 'Community Feed', href: '/community' },
          { label: 'Explore Players', href: '/explore' },
        ],
      },
      {
        label: 'Progress & Rex',
        description: 'Dino companion, playtime recap & trophy shelf.',
        bgColor: '#13241A',
        textColor: '#ECFDF5',
        links: [
          { label: 'Dino Companion Studio', href: '/companion' },
          { label: 'Gaming Stats & Recap', href: '/stats' },
          { label: 'Achievements', href: '/achievements' },
          ...(user
            ? [
                { label: `Profile (@${user.username})`, href: `/u/${encodeURIComponent(user.username)}` },
                { label: 'Settings', href: '/settings' },
              ]
            : [{ label: 'Sign In', href: '/login' }]),
        ],
      },
    ];
  }, [theme, user]);

  if (hideChrome) {
    return (
      <div className="h-[100dvh] w-full overflow-hidden bg-[#08090B] text-[#F4F4F5]">
        {children}
        <OfflineIndicator />
      </div>
    );
  }

  const lowEnd = performancePreset === 'low-end';

  return (
    <div
      className={`min-h-[100dvh] flex flex-col bg-[#F6F6F4] dark:bg-[#0C0D10] hub-ambient-bg text-[#141518] dark:text-[#F4F4F5] transition-colors duration-200 ${
        lowEnd ? 'low-end-mode' : ''
      }`}
    >
      {/* Floating CardNav Header with Top Breathing Room & Dino Logo */}
      <header className="sticky top-0 z-40 pt-[calc(1rem+env(safe-area-inset-top))] sm:pt-[calc(1.25rem+env(safe-area-inset-top))] pb-3 px-4 sm:px-8 bg-gradient-to-b from-[#F6F6F4]/95 via-[#F6F6F4]/65 to-transparent dark:from-[#0C0D10]/95 dark:via-[#0C0D10]/65 dark:to-transparent pointer-events-none">
        <div className="pointer-events-auto max-w-7xl mx-auto flex items-center justify-center">
          <CardNav
            items={cardNavItems}
            logo={
              <span className="inline-flex items-center gap-2 h-7 leading-none whitespace-nowrap font-display text-base font-extrabold tracking-tight text-current">
                <img
                  src={BRAND_ICON_SRC}
                  alt=""
                  width={26}
                  height={26}
                  style={{ width: 26, height: 26 }}
                  className="w-[26px] h-[26px] object-contain pixelated shrink-0"
                />
                <span>alawiEMU</span>
              </span>
            }
            logoAlt="alawiEMU Home"
            logoHref="/"
            cta={{
              label: user ? 'Insert ROM' : 'Sign Up',
              onClick: () => (user ? onTriggerRomUpload() : onNavigate('/signup')),
            }}
            theme={theme}
            surface={lowEnd ? 'solid' : 'glass'}
            cardEffect="rise"
            maxWidth={960}
            cardHeight={168}
            accentColor="#F97316"
            intro={!lowEnd}
            linkComponent={SpaLink}
            ariaLabel="Primary navigation"
          />
        </div>
      </header>

      <main className="flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        <FlowPageTransition routeKey={route} lowEnd={lowEnd}>
          {children}
        </FlowPageTransition>
      </main>

      {/* Compact Hub Status Bar Footer */}
      <footer className="border-t border-neutral-200 dark:border-white/[0.07] bg-[#ECECE8]/85 dark:bg-[#0E1015]/90 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0 px-safe">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col md:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5">
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, '/')}
              className="inline-flex items-center gap-2 font-display text-sm font-bold tracking-tight text-[#141518] dark:text-[#F4F4F5]"
            >
              <img
                src={BRAND_ICON_SRC}
                alt="alawiEMU mascot"
                width={20}
                height={20}
                className="w-5 h-5 object-contain pixelated shrink-0"
              />
              <span>alawiEMU</span>
            </a>
            <span className="px-2 py-0.5 rounded-full border border-[#F97316]/35 bg-[#F97316]/10 text-[10px] font-semibold text-[#F97316]">
              Early Beta
            </span>
            <span className="text-neutral-400 dark:text-neutral-600" aria-hidden="true">·</span>
            <span className="text-neutral-600 dark:text-neutral-400">
              Open-source engine by{' '}
              <a
                href="https://github.com/vexcorez/alawiEMUx"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#141518] dark:text-[#F4F4F5] hover:text-[#F97316] underline decoration-neutral-400/50 underline-offset-2 transition-colors"
              >
                Ali (vexcorez)
              </a>
            </span>
          </div>

          <nav aria-label="Hub shortcuts" className="flex flex-wrap items-center justify-center gap-4 text-neutral-600 dark:text-neutral-400 font-medium">
            <a href="/library" onClick={(e) => handleLinkClick(e, '/library')} className="hover:text-[#F97316] transition-colors">
              Library
            </a>
            <a href="/saves" onClick={(e) => handleLinkClick(e, '/saves')} className="hover:text-[#F97316] transition-colors">
              Vault
            </a>
            <a href="/party" onClick={(e) => handleLinkClick(e, '/party')} className="hover:text-[#F97316] transition-colors">
              Party
            </a>
            <a href="/how-it-works" onClick={(e) => handleLinkClick(e, '/how-it-works')} className="hover:text-[#F97316] transition-colors">
              How It Works
            </a>
            <a href="/legal" onClick={(e) => handleLinkClick(e, '/legal')} className="hover:text-[#F97316] transition-colors">
              Legal
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                title="Open Command Palette (Ctrl+K)"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] rounded-full border border-neutral-300 dark:border-white/10 bg-white/80 dark:bg-[#181A20] hover:border-[#F97316]/50 text-xs font-medium text-neutral-600 dark:text-neutral-300 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-[#F97316]" />
                <span>Quick Jump</span>
                <kbd className="text-[10px] text-neutral-400 border border-neutral-300 dark:border-white/10 rounded px-1">
                  Ctrl K
                </kbd>
              </button>
            )}
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="group inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full border border-neutral-300 dark:border-white/10 bg-white/80 dark:bg-[#181A20] hover:border-[#F97316]/50 text-xs font-medium text-neutral-700 dark:text-neutral-200 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-[#F97316] transition-transform duration-300 group-hover:rotate-45" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[#F97316] transition-transform duration-300 group-hover:-rotate-12" />
              )}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#F6F6F4]/95 dark:bg-[#0E1015]/95 backdrop-blur-md border-t border-neutral-200 dark:border-white/10 pb-safe-nav px-safe"
      >
        <div className="grid grid-cols-4 h-14">
          {mobileTabs.map(({ id, label, path, Icon }) => {
            const active =
              route === id ||
              (id === 'library' && route === 'game') ||
              (id === 'party' && (route === 'community' || route === 'explore')) ||
              (id === 'profile' && (route === 'signup' || route === 'login' || route === 'settings'));
            return (
              <button
                key={id}
                type="button"
                onClick={() => onNavigate(path)}
                aria-current={active ? 'page' : undefined}
                className={`no-lift relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'text-[#F97316]'
                    : 'text-neutral-600 dark:text-[#A1A1AA]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-tab-pill"
                    transition={SPRING_TACTILE}
                    className="absolute top-1 w-8 h-0.5 rounded-full bg-[#F97316]"
                  />
                )}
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
