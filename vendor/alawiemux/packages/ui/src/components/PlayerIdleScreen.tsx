import { useRef } from 'react';
import { FolderOpen, Play } from 'lucide-react';
import { HOMEBREW_CATALOG, type HomebrewCartridgeEntry } from '../catalog/homebrewCatalog';
import { BrandMark } from './BrandMark';

interface PlayerIdleScreenProps {
  readonly bootingLabel: string | null;
  readonly logoSrc?: string;
  readonly brandName?: string;
  readonly onPickRomFile: (file: File) => void;
  readonly onLaunchHomebrew: (entry: HomebrewCartridgeEntry) => void;
  readonly onLaunchDemo: () => void;
}

export function PlayerIdleScreen({
  bootingLabel,
  logoSrc,
  brandName = 'AlawiEMUx',
  onPickRomFile,
  onLaunchHomebrew,
  onLaunchDemo,
}: PlayerIdleScreenProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center overflow-y-auto bg-[radial-gradient(ellipse_at_top,rgba(52,211,153,0.12),transparent_55%),#090C0B] p-4 pb-24 sm:p-8 sm:pb-28">
      <div className="liquid-glass-sheet w-full max-w-2xl space-y-6 rounded-[32px] p-5 sm:p-7">
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
          <BrandMark
            {...(logoSrc !== undefined ? { logoSrc } : {})}
            brandName={brandName}
            size="lg"
          />
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-white">{brandName}</h1>
            <p className="text-xs font-mono uppercase tracking-wider text-[#98AAA3]">
              No Cartridge Mounted - Drop ROM or Multi-Disc Set
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            disabled={bootingLabel !== null}
            onClick={() => fileInputRef.current?.click()}
            className="liquid-glass-btn inline-flex min-h-[48px] flex-1 items-center justify-center gap-2.5 rounded-full border border-white/16 bg-white/10 px-5 text-sm font-medium text-white hover:bg-white/16 disabled:opacity-45"
          >
            <FolderOpen className="h-4 w-4 text-[var(--emu-accent,#34D399)]" strokeWidth={1.75} />
            <span>Open ROM / Disc</span>
          </button>

          <button
            type="button"
            disabled={bootingLabel !== null}
            onClick={onLaunchDemo}
            className="liquid-glass-btn inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--emu-accent,#34D399)] px-6 text-sm font-semibold text-[#06120D] shadow-[0_8px_24px_-6px_rgba(52,211,153,0.45)] hover:opacity-95 disabled:opacity-45"
          >
            <Play className="h-4 w-4" strokeWidth={2} />
            <span>Signal Test Cart</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file !== undefined) onPickRomFile(file);
              e.target.value = '';
            }}
          />
        </div>

        <div className="space-y-3 border-t border-white/10 pt-5">
          <div className="flex items-center justify-between text-xs text-[#98AAA3]">
            <span className="font-medium text-white/85">Homebrew</span>
            <span>Cached Wasm Cores</span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {HOMEBREW_CATALOG.map((entry) => (
              <button
                key={entry.id}
                type="button"
                disabled={bootingLabel !== null}
                onClick={() => onLaunchHomebrew(entry)}
                className="liquid-glass-btn flex min-h-[54px] items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-left hover:border-white/22 hover:bg-white/10 disabled:opacity-45"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-white">{entry.title}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#98AAA3]">
                    <span>{entry.systemTag}</span>
                    <span aria-hidden="true">/</span>
                    <span>{entry.genre}</span>
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/8 text-white/80">
                  <Play className="h-3.5 w-3.5" strokeWidth={2} />
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
