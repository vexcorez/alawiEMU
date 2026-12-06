import React from 'react';
import { ArrowRight, ArrowUpRight, HardDriveUpload, UserPlus } from 'lucide-react';
import type { PerformancePreset } from '../lib/emulatorLogic';
import { SYSTEM_LIST, VENDOR_ORDER } from '../lib/systems';
import { TactileButton } from './MotionPrimitives';
import { AnimatedContent } from './reactbits';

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
  const lowEnd = performancePreset === 'low-end';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14 space-y-10">
      <AnimatedContent
        trigger="mount"
        distance={lowEnd ? 0 : 18}
        duration={lowEnd ? 0.01 : 0.4}
        animateOpacity={!lowEnd}
      >
        <header className="space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-neutral-100 dark:bg-white/[0.05] border border-neutral-200 dark:border-white/10 text-xs font-semibold text-[#F97316]">
            <span>Early Beta Guide</span>
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#141518] dark:text-[#F4F4F5]">
            Play your classic games right in your browser.
          </h1>
          <p className="text-base text-neutral-600 dark:text-neutral-400 max-w-2xl leading-relaxed">
            No complicated setups, no sketchy downloads, and no technical hoops. Here is everything alawiEMU does for you in plain English.
          </p>
        </header>
      </AnimatedContent>

      {/* Plain-English 4 Steps */}
      <section aria-label="Simple steps" className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        {[
          {
            num: '1',
            title: 'Bring a game file you own',
            text: 'Drag any retro game file onto the website or click Insert ROM. We automatically recognize what console it belongs to and set up the buttons for you.',
          },
          {
            num: '2',
            title: 'Your saves follow you everywhere',
            text: 'Save inside your game or make instant Save States whenever you want. Your progress is saved to your personal account so you can switch between your computer and phone.',
          },
          {
            num: '3',
            title: 'Play together or link a Pokemon run',
            text: 'Open a Party Room code so a friend can watch your screen or plug into Player 2. Playing Pokemon? Soul Link watches your team so linked partners stay synced.',
          },
          {
            num: '4',
            title: 'Tuned for fast and slow devices',
            text: 'Whether you are on a gaming PC or an older phone or Chromebook, pick a speed mode below so your games run smoothly without crackling audio.',
          },
        ].map((step) => (
          <div key={step.num} className="bento-tile p-6 space-y-2">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#F97316]/15 text-xs font-bold text-[#F97316]">
              {step.num}
            </span>
            <h2 className="font-display text-lg font-bold text-[#141518] dark:text-[#F4F4F5]">
              {step.title}
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              {step.text}
            </p>
          </div>
        ))}
      </section>

      {/* Simple Device Speed Picker */}
      <section className="bento-tile p-6 sm:p-8 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            Pick how fast your device is
          </h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            You can change this anytime in Settings or while playing.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            {
              id: 'low-end' as PerformancePreset,
              label: 'Low-End & Older Phones',
              desc: 'Turns off extra visual effects so games stay fast and smooth.',
            },
            {
              id: 'balanced' as PerformancePreset,
              label: 'Balanced (Default)',
              desc: 'Best mix of smooth speed, sharp pixels, and rewind support.',
            },
            {
              id: 'crisp' as PerformancePreset,
              label: 'Crisp & High Quality',
              desc: 'Full resolution and visual polish for modern laptops and desktops.',
            },
          ].map((opt) => {
            const active = performancePreset === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangePreset(opt.id)}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#F97316] bg-[#F97316]/10'
                    : 'border-neutral-200 dark:border-white/10 bg-white dark:bg-[#101217] hover:border-neutral-400 dark:hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-bold text-sm text-[#141518] dark:text-[#F4F4F5]">
                    {opt.label}
                  </span>
                  {active && <span className="text-[11px] font-bold text-[#22C55E]">Active</span>}
                </div>
                <p className="mt-1.5 text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  {opt.desc}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Complete 42-System Catalog grouped by Brand */}
      <section className="bento-tile p-6 sm:p-8 space-y-5">
        <div>
          <h2 className="font-display text-xl font-bold text-[#141518] dark:text-[#F4F4F5]">
            All {SYSTEM_LIST.length} Supported Consoles
          </h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
            Most consoles work right away with zero extra files. Simply drop in your game file to start.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {VENDOR_ORDER.map((vendor) => {
            const group = SYSTEM_LIST.filter((s) => s.vendor === vendor);
            if (group.length === 0) return null;
            return (
              <div
                key={vendor}
                className="rounded-xl bg-neutral-50 dark:bg-[#101217] border border-neutral-200 dark:border-white/10 p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display font-bold text-sm text-[#F97316]">{vendor}</h3>
                  <span className="text-[11px] text-neutral-500">{group.length} systems</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {group.map((sys) => (
                    <span
                      key={sys.id}
                      className="px-2 py-0.5 rounded bg-white dark:bg-[#181A20] border border-neutral-200 dark:border-white/10 text-xs text-neutral-700 dark:text-neutral-300"
                    >
                      {sys.name}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Early Beta & Technical Docs on GitHub */}
      <section className="bento-tile p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-xl">
          <h2 className="font-display text-lg font-bold text-[#141518] dark:text-[#F4F4F5]">
            Curious about the code behind alawiEMUx?
          </h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
            alawiEMU is still in Early Beta, so you may spot bugs here and there. All the technical details on how the emulator works live in our open-source GitHub repository.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <a
            href="https://github.com/vexcorez/alawiEMUx"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl border border-neutral-300 dark:border-white/15 bg-white dark:bg-[#101217] hover:border-[#F97316] text-xs font-semibold"
          >
            <span>alawiEMUx on GitHub</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
          <TactileButton
            type="button"
            onClick={() => onNavigate('/signup')}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#F97316] text-[#08090B] text-xs font-bold cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Get Started</span>
          </TactileButton>
          <button
            type="button"
            onClick={onTriggerRomUpload}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl border border-neutral-300 dark:border-white/15 hover:border-[#22C55E] text-xs font-semibold cursor-pointer"
          >
            <HardDriveUpload className="w-3.5 h-3.5 text-[#22C55E]" />
            <span>Insert Game</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </section>
    </div>
  );
};
