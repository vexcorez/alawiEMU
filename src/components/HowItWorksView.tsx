import React from 'react';
import {
  ArrowRight,
  Cloud,
  Cpu,
  HardDrive,
  Layers,
  ShieldCheck,
  Sliders,
  Smartphone,
} from 'lucide-react';
import {
  getPerformancePresetConfig,
  type PerformancePreset,
} from '../lib/emulatorLogic';
import { SYSTEM_LIST } from '../lib/systems';
import { RevealBlock, TactileButton } from './MotionPrimitives';

interface HowItWorksViewProps {
  performancePreset: PerformancePreset;
  onChangePreset: (preset: PerformancePreset) => void;
  onNavigate: (path: string) => void;
  onTriggerRomUpload: () => void;
}

export const HowItWorksView: React.FC<HowItWorksViewProps> = ({
  performancePreset,
  onChangePreset,
  onNavigate,
  onTriggerRomUpload,
}) => {
  const activeConfig = getPerformancePresetConfig(performancePreset);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 space-y-16">
      {/* Page Header */}
      <RevealBlock className="pb-8 border-b border-neutral-200 dark:border-[#24272E] flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-3 max-w-2xl">
          <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
            Platform Architecture · Hardware Profiles · Supported Systems
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
            How alawiEMU works
          </h1>
          <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed">
            Every cartridge executes locally inside your browser for instant responsiveness while your private ROM backups, named save states, backup history, playtime stats, and achievements sync through alawiEMU Cloud Sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <TactileButton
            type="button"
            onClick={onTriggerRomUpload}
            className="px-4 py-2.5 min-h-[44px] rounded-lg bg-[#D4441F] hover:bg-[#BE3A18] text-white text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            Load a ROM
          </TactileButton>
          <button
            type="button"
            onClick={() => onNavigate('/signup')}
            className="px-4 py-2.5 min-h-[44px] rounded-lg border border-neutral-300 dark:border-[#2B2F36] hover:bg-neutral-200/70 dark:hover:bg-[#191B1F] text-sm font-medium whitespace-nowrap cursor-pointer"
          >
            Create Account
          </button>
        </div>
      </RevealBlock>

      {/* Section 01 & 02: Local ROM Sandboxing + alawiEMU Cloud Sync */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        <div className="lg:col-span-6 space-y-4">
          <div className="flex items-center gap-2.5 text-[#D4441F] dark:text-[#FF7A52]">
            <HardDrive className="w-5 h-5" />
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#141518] dark:text-[#F4F4F5]">
              01. Private Cloud ROM Vault &amp; Offline Cache
            </h2>
          </div>
          <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed">
            When you import a cartridge backup, alawiEMU inspects its header locally, computes a deterministic SHA-256 fingerprint, caches it in your browser&apos;s IndexedDB for offline play, and uploads a private copy to your personal alawiEMU Cloud Vault. Sign in on any other device to download and play your synced cartridges automatically.
          </p>
          <dl className="pt-4 border-t border-neutral-200 dark:border-[#24272E] grid grid-cols-2 gap-4 text-xs">
            <div>
              <dt className="text-neutral-500">Storage Architecture</dt>
              <dd className="mt-1 font-mono text-sm font-medium">IndexedDB + Private Cloud Vault</dd>
            </div>
            <div>
              <dt className="text-neutral-500">Cartridge Identity</dt>
              <dd className="mt-1 font-mono text-sm font-medium">Binary Header + SHA-256</dd>
            </div>
          </dl>
        </div>

        <div className="lg:col-span-6 space-y-4">
          <div className="flex items-center gap-2.5 text-[#7C9A7A]">
            <Cloud className="w-5 h-5" />
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#141518] dark:text-[#F4F4F5]">
              02. alawiEMU Cloud Sync & Save Vault
            </h2>
          </div>
          <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed">
            Every named save slot and SRAM write is committed locally first for zero-latency offline play, then synchronized to your private Cloud Save Vault by cartridge fingerprint. Before overwriting any slot, alawiEMU archives a version backup and detects cross-device conflicts without silent data loss.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/saves')}
              className="inline-flex items-center gap-2 text-sm font-medium text-[#D4441F] dark:text-[#FF7A52] hover:underline cursor-pointer"
            >
              <span>Open Cloud Save Vault</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Section 03: Interactive Low-End Hardware Optimizer */}
      <section className="pt-12 border-t border-neutral-200 dark:border-[#24272E] grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        <div className="lg:col-span-5 space-y-4">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
            03. Tuned so low-end hardware stays cool
          </h2>
          <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed">
            Instead of forcing heavy post-processing shaders until budget phones throttle, alawiEMU lets you lock native 1x resolution, automatic frameskip, and wider audio buffers. Your chosen profile syncs with your account across every console system.
          </p>
          <div className="pt-2 space-y-3 text-sm text-neutral-600 dark:text-neutral-400">
            <div className="flex items-start gap-2.5">
              <Smartphone className="w-4 h-4 text-[#7C9A7A] mt-0.5 shrink-0" />
              <span>Dedicated mobile handheld layout with ergonomic thumb-zone controls and 44px+ hitboxes.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Layers className="w-4 h-4 text-[#7C9A7A] mt-0.5 shrink-0" />
              <span>Validated Action Replay, GameShark, CWCheat, and Game Genie cheat manager.</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F] p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-neutral-200 dark:border-[#24272E]">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Sliders className="w-4 h-4 text-[#D4441F] dark:text-[#FF7A52]" />
              <span>Active Hardware Profile</span>
            </div>
            <div
              role="group"
              aria-label="Select hardware performance preset"
              className="inline-flex rounded-lg bg-neutral-100 dark:bg-[#111214] p-1 border border-neutral-200 dark:border-[#2B2F36]"
            >
              {(['low-end', 'balanced', 'crisp'] as PerformancePreset[]).map((preset) => {
                const label =
                  preset === 'low-end'
                    ? 'Low-End Safe'
                    : preset === 'balanced'
                    ? 'Balanced'
                    : 'Crisp Native';
                const active = performancePreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onChangePreset(preset)}
                    className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#D4441F] text-white'
                        : 'text-neutral-600 dark:text-neutral-400 hover:text-[#141518] dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">
            {activeConfig.description}
          </p>

          <dl className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5 border-t border-neutral-200 dark:border-[#24272E]">
            <div>
              <dt className="text-xs text-neutral-500">Render Scale</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums">
                {activeConfig.renderScale}x
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Auto Frameskip</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums">
                {activeConfig.frameSkip} frame
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Audio Buffer</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums">
                {activeConfig.audioLatencyMs} ms
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Rewind Ring</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums">
                {activeConfig.rewindEnabled ? `${activeConfig.rewindBufferSeconds}s` : 'Off'}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Section 04: Supported Systems Matrix */}
      <section id="systems" className="pt-12 border-t border-neutral-200 dark:border-[#24272E]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              04. Supported Systems & Low-End Readiness
            </h2>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400 max-w-2xl">
              Honest browser performance expectations per console architecture. Heavy systems default to 1x framebuffer scaling so older devices stay responsive.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-neutral-500">
            <Cpu className="w-4 h-4 text-[#7C9A7A]" />
            <span>In-Browser Runtime + Hardware Scaling</span>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-[#2B2F36] bg-white dark:bg-[#191B1F]">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-[#2B2F36] text-xs text-neutral-500 dark:text-neutral-400">
                <th scope="col" className="py-3.5 px-4 font-medium">Console</th>
                <th scope="col" className="py-3.5 px-4 font-medium">Formats</th>
                <th scope="col" className="py-3.5 px-4 font-medium">Native Res</th>
                <th scope="col" className="py-3.5 px-4 font-medium">Low-End Load</th>
                <th scope="col" className="py-3.5 px-4 font-medium">Engineering Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-[#24272E]">
              {SYSTEM_LIST.map((sys) => {
                const tierLabel =
                  sys.performanceTier === 'ultra-light'
                    ? 'Ultra-Light'
                    : sys.performanceTier === 'balanced'
                    ? 'Balanced'
                    : sys.performanceTier === 'demanding'
                    ? 'Frameskip Auto'
                    : 'Vault & Advisory';
                const tierColor =
                  sys.performanceTier === 'ultra-light'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : sys.performanceTier === 'balanced'
                    ? 'text-sky-600 dark:text-sky-400'
                    : sys.performanceTier === 'demanding'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-neutral-500 dark:text-neutral-400';

                return (
                  <tr
                    key={sys.id}
                    className="hover:bg-neutral-50 dark:hover:bg-[#1E2127] transition-colors"
                  >
                    <td className="py-3.5 px-4 font-medium whitespace-nowrap">{sys.name}</td>
                    <td className="py-3.5 px-4 font-mono text-xs text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                      {sys.extensions.join(', ')}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                      {sys.nativeWidth}×{sys.nativeHeight}
                    </td>
                    <td className={`py-3.5 px-4 text-xs font-medium whitespace-nowrap ${tierColor}`}>
                      {tierLabel}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-neutral-600 dark:text-neutral-400 min-w-[260px]">
                      {sys.lowEndNote}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-6 flex items-center gap-2.5 text-xs text-neutral-500 dark:text-neutral-400">
          <ShieldCheck className="w-4 h-4 text-[#7C9A7A] shrink-0" />
          <span>
            Cloud-synced ROM backups are strictly private to your authenticated alawiEMU account, verified by SHA-256 fingerprint, and never exposed in public profiles or community game cards.
          </span>
        </div>
      </section>
    </div>
  );
};
