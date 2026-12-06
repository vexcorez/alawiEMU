import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Home,
  Moon,
  Play,
  Scale,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trophy,
  User as UserIcon,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { PerformancePreset } from '../lib/emulatorLogic';
import type { RomEntry } from '../lib/localDb';
import type { PlatformUser } from '../lib/platformTypes';
import { CONSOLE_SYSTEMS } from '../lib/systems';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  roms: RomEntry[];
  user: PlatformUser | null;
  theme: 'dark' | 'light';
  performancePreset: PerformancePreset;
  onNavigate: (path: string) => void;
  onLaunchRom: (rom: RomEntry) => void;
  onToggleTheme: () => void;
  onChangePreset: (preset: PerformancePreset) => void;
}

interface PaletteItem {
  id: string;
  section: 'Games' | 'Hub' | 'Quick Actions';
  label: string;
  hint: string;
  keywords: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  roms,
  user,
  theme,
  performancePreset,
  onNavigate,
  onLaunchRom,
  onToggleTheme,
  onChangePreset,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const navItems: PaletteItem[] = [
      {
        id: 'nav-home',
        section: 'Hub',
        label: 'Home Hub',
        hint: '/',
        keywords: 'home hub start overview',
        icon: <Home className="w-4 h-4 text-[#F97316]" />,
        run: () => onNavigate('/'),
      },
      {
        id: 'nav-library',
        section: 'Hub',
        label: 'ROM Library',
        hint: '/library',
        keywords: 'library cartridges roms play',
        icon: <FolderOpen className="w-4 h-4 text-[#F97316]" />,
        run: () => onNavigate('/library'),
      },
      {
        id: 'nav-saves',
        section: 'Hub',
        label: 'Cloud Save Vault',
        hint: '/saves',
        keywords: 'saves states sram vault backups cloud',
        icon: <HardDrive className="w-4 h-4 text-[#22C55E]" />,
        run: () => onNavigate('/saves'),
      },
      {
        id: 'nav-party',
        section: 'Hub',
        label: 'Party Room & Couch Play',
        hint: '/party',
        keywords: 'party multiplayer couch co-op webrtc soul link',
        icon: <Users className="w-4 h-4 text-[#F97316]" />,
        run: () => onNavigate('/party'),
      },
      {
        id: 'nav-how',
        section: 'Hub',
        label: 'alawiEMUx Engine & Architecture',
        hint: '/how-it-works',
        keywords: 'how it works engine alawiemux architecture security',
        icon: <Gamepad2 className="w-4 h-4 text-[#22C55E]" />,
        run: () => onNavigate('/how-it-works'),
      },
      {
        id: 'nav-community',
        section: 'Hub',
        label: 'Community Feed & Checkpoints',
        hint: '/community',
        keywords: 'community social feed checkpoints cheats',
        icon: <Compass className="w-4 h-4 text-[#F97316]" />,
        run: () => onNavigate('/community'),
      },
      {
        id: 'nav-achievements',
        section: 'Hub',
        label: 'Achievements & Trophies',
        hint: '/achievements',
        keywords: 'achievements trophies badges',
        icon: <Trophy className="w-4 h-4 text-[#F97316]" />,
        run: () => onNavigate('/achievements'),
      },
      {
        id: 'nav-companion',
        section: 'Hub',
        label: 'Dino Companion Studio',
        hint: '/companion',
        keywords: 'dino rex companion customize',
        icon: <Sparkles className="w-4 h-4 text-[#22C55E]" />,
        run: () => onNavigate('/companion'),
      },
      {
        id: 'nav-settings',
        section: 'Hub',
        label: user ? 'Account & Core Settings' : 'Sign In / Create Account',
        hint: user ? '/settings' : '/login',
        keywords: 'settings account login signup profile cache controller',
        icon: user ? (
          <Settings className="w-4 h-4 text-[#A1A1AA]" />
        ) : (
          <UserIcon className="w-4 h-4 text-[#F97316]" />
        ),
        run: () => onNavigate(user ? '/settings' : '/login'),
      },
      {
        id: 'nav-legal',
        section: 'Hub',
        label: 'Legal, Beta Terms & BYOR Policy',
        hint: '/legal',
        keywords: 'legal privacy terms dmca byor open source beta license',
        icon: <Scale className="w-4 h-4 text-[#A1A1AA]" />,
        run: () => onNavigate('/legal'),
      },
    ];

    const romItems: PaletteItem[] = roms.slice(0, 40).map((r) => ({
      id: `rom-${r.id}`,
      section: 'Games',
      label: r.title,
      hint: CONSOLE_SYSTEMS[r.systemId]?.shortName ?? r.systemId.toUpperCase(),
      keywords: `${r.title} ${r.systemId} ${r.filename}`,
      icon: <Play className="w-4 h-4 text-[#22C55E]" />,
      run: () => onLaunchRom(r),
    }));

    const actionItems: PaletteItem[] = [
      {
        id: 'act-theme',
        section: 'Quick Actions',
        label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        hint: `Current: ${theme}`,
        keywords: 'theme dark light appearance',
        icon:
          theme === 'dark' ? (
            <Sun className="w-4 h-4 text-[#F97316]" />
          ) : (
            <Moon className="w-4 h-4 text-[#F97316]" />
          ),
        run: onToggleTheme,
      },
      {
        id: 'act-preset-low',
        section: 'Quick Actions',
        label: 'Hardware Preset: Low-End Safe',
        hint: performancePreset === 'low-end' ? 'Active' : '1x · Auto frameskip',
        keywords: 'preset low end performance frameskip potato',
        icon: <Zap className="w-4 h-4 text-[#22C55E]" />,
        run: () => onChangePreset('low-end'),
      },
      {
        id: 'act-preset-balanced',
        section: 'Quick Actions',
        label: 'Hardware Preset: Balanced',
        hint: performancePreset === 'balanced' ? 'Active' : '60fps · 10s rewind',
        keywords: 'preset balanced performance',
        icon: <Zap className="w-4 h-4 text-[#F97316]" />,
        run: () => onChangePreset('balanced'),
      },
      {
        id: 'act-preset-crisp',
        section: 'Quick Actions',
        label: 'Hardware Preset: Crisp Native',
        hint: performancePreset === 'crisp' ? 'Active' : '2x scale · 20s rewind',
        keywords: 'preset crisp native performance',
        icon: <Zap className="w-4 h-4 text-[#F97316]" />,
        run: () => onChangePreset('crisp'),
      },
    ];

    const all = [...romItems, ...navItems, ...actionItems];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 14);
    const terms = q.split(/\s+/).filter(Boolean);
    return all
      .filter((item) => {
        const hay = `${item.label} ${item.hint} ${item.keywords}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 14);
  }, [
    onChangePreset,
    onLaunchRom,
    onNavigate,
    onToggleTheme,
    performancePreset,
    query,
    roms,
    theme,
    user,
  ]);

  useEffect(() => {
    setSelectedIndex((prev) => (items.length === 0 ? 0 : Math.min(prev, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => (items.length === 0 ? 0 : (i + 1) % items.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => (items.length === 0 ? 0 : (i - 1 + items.length) % items.length));
      } else if (e.key === 'Enter' && items[selectedIndex]) {
        e.preventDefault();
        const picked = items[selectedIndex];
        onClose();
        picked.run();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [items, onClose, open, selectedIndex]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-neutral-300 dark:border-white/15 bg-white dark:bg-[#14161C] shadow-2xl overflow-hidden text-[#141518] dark:text-[#F4F4F5]"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-neutral-200 dark:border-white/10">
          <Search className="w-4 h-4 text-[#F97316] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to game, Hub page, or quick action..."
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-neutral-500"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-md text-neutral-500 hover:text-[#F97316] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5 divide-y divide-neutral-100 dark:divide-white/5">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-neutral-500">
              No matching ROMs, pages, or commands.
            </div>
          ) : (
            items.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    onClose();
                    item.run();
                  }}
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F97316]/12 text-[#141518] dark:text-white'
                      : 'hover:bg-neutral-100 dark:hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-lg border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#101217] flex items-center justify-center shrink-0">
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{item.label}</div>
                      <div className="text-[11px] text-neutral-500">{item.section}</div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-neutral-100 dark:bg-[#101217] border border-neutral-200 dark:border-white/10 text-[10px] font-medium text-neutral-500 dark:text-neutral-400 shrink-0">
                    {item.hint}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#101217] flex items-center justify-between text-[11px] text-neutral-500">
          <span>Arrows to select · Enter to run</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
};
