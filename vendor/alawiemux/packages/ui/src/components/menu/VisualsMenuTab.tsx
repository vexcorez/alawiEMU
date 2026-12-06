import type { DeviceProfile, PerformanceMode, ShaderId, WatermarkMode } from '@alawiemux/types';
import type { PlayerAspectChoice } from '../../types';

interface VisualsMenuTabProps {
  readonly activeShader: ShaderId;
  readonly aspectMode: PlayerAspectChoice;
  readonly brightness: number;
  readonly contrast: number;
  readonly performanceMode: PerformanceMode;
  readonly deviceProfile: DeviceProfile;
  readonly watermarkMode: WatermarkMode;
  readonly onSelectShader: (shader: ShaderId) => void;
  readonly onSelectAspect: (aspect: PlayerAspectChoice) => void;
  readonly onBrightnessChange: (value: number) => void;
  readonly onContrastChange: (value: number) => void;
  readonly onPerformanceModeChange: (mode: PerformanceMode) => void;
  readonly onWatermarkChange: (mode: WatermarkMode) => void;
}

const SHADER_PRESETS: readonly {
  readonly id: ShaderId;
  readonly label: string;
  readonly hint: string;
}[] = [
  { id: 'sharp-integer', label: 'Crisp Pixels', hint: 'Clean nearest scaling' },
  { id: 'crt-aperture', label: 'CRT Scanlines', hint: 'Classic television mask' },
  { id: 'lcd-grid', label: 'Handheld LCD', hint: 'Sub-pixel portable grid' },
];

const ASPECT_OPTIONS: readonly { readonly id: PlayerAspectChoice; readonly label: string }[] = [
  { id: 'native', label: 'Original' },
  { id: '4:3', label: '4:3' },
  { id: 'fill', label: 'Fill Screen' },
];

const PERF_OPTIONS: readonly { readonly id: PerformanceMode; readonly label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'low-end', label: 'Low-End' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'high', label: 'High' },
];

const WATERMARK_OPTIONS: readonly { readonly id: WatermarkMode; readonly label: string }[] = [
  { id: 'boot-only', label: 'Boot Splash' },
  { id: 'always', label: 'Always On' },
  { id: 'hidden', label: 'Hidden' },
];

const TIER_LABEL: Record<DeviceProfile['effectiveTier'], string> = {
  'low-end': 'Low-End Saver',
  balanced: 'Balanced',
  'high-performance': 'High Performance',
};

export function VisualsMenuTab({
  activeShader,
  aspectMode,
  brightness,
  contrast,
  performanceMode,
  deviceProfile,
  watermarkMode,
  onSelectShader,
  onSelectAspect,
  onBrightnessChange,
  onContrastChange,
  onPerformanceModeChange,
  onWatermarkChange,
}: VisualsMenuTabProps) {
  return (
    <div className="space-y-6">
      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-white">Display Filter</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {SHADER_PRESETS.map((preset) => {
            const active = activeShader === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectShader(preset.id)}
                className={`liquid-glass-btn min-h-[60px] rounded-[20px] border px-3.5 py-2.5 text-left ${
                  active
                    ? 'border-[var(--emu-accent,#34D399)]/70 bg-[var(--emu-accent,#34D399)]/15 text-white'
                    : 'border-white/10 bg-white/[0.04] text-white/85 hover:border-white/20 hover:bg-white/[0.08]'
                }`}
              >
                <div className="text-xs font-semibold">{preset.label}</div>
                <div className="mt-0.5 text-[11px] text-[#98AAA3]">{preset.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-white">Aspect Ratio</h3>
        <div className="grid grid-cols-3 gap-1.5 rounded-full border border-white/10 bg-white/[0.04] p-1">
          {ASPECT_OPTIONS.map((opt) => {
            const active = aspectMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectAspect(opt.id)}
                className={`liquid-glass-btn min-h-[38px] rounded-full px-3 text-xs font-medium ${
                  active
                    ? 'bg-[var(--emu-accent,#34D399)] text-[#06120D] font-semibold'
                    : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="space-y-2 rounded-[20px] border border-white/10 bg-white/[0.04] p-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-white">Brightness</span>
            <span className="font-mono text-[#98AAA3] tabular-nums">{brightness}%</span>
          </div>
          <input
            type="range"
            min={60}
            max={140}
            value={brightness}
            onChange={(e) => onBrightnessChange(Number(e.target.value))}
            className="w-full cursor-pointer accent-[var(--emu-accent,#34D399)]"
          />
        </label>

        <label className="space-y-2 rounded-[20px] border border-white/10 bg-white/[0.04] p-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-white">Contrast</span>
            <span className="font-mono text-[#98AAA3] tabular-nums">{contrast}%</span>
          </div>
          <input
            type="range"
            min={70}
            max={140}
            value={contrast}
            onChange={(e) => onContrastChange(Number(e.target.value))}
            className="w-full cursor-pointer accent-[var(--emu-accent,#34D399)]"
          />
        </label>
      </div>

      <div className="space-y-2.5 rounded-[22px] border border-white/10 bg-white/[0.04] p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">Performance</h3>
          <span className="rounded-full border border-white/12 bg-white/8 px-2.5 py-0.5 text-[11px] font-medium text-[var(--emu-accent,#34D399)]">
            {TIER_LABEL[deviceProfile.effectiveTier]}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5 rounded-full border border-white/10 bg-black/25 p-1">
          {PERF_OPTIONS.map((opt) => {
            const active = performanceMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onPerformanceModeChange(opt.id)}
                className={`liquid-glass-btn min-h-[36px] rounded-full px-2 text-xs font-medium ${
                  active
                    ? 'bg-white/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                    : 'text-white/70 hover:bg-white/8 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-[#98AAA3]">
          Auto sets DPR cap, frame skip budget, and VFS cache size from device hardware.
        </p>
      </div>

      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-white">Canvas Watermark</h3>
        <div className="grid grid-cols-3 gap-1.5 rounded-full border border-white/10 bg-white/[0.04] p-1">
          {WATERMARK_OPTIONS.map((opt) => {
            const active = watermarkMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onWatermarkChange(opt.id)}
                className={`liquid-glass-btn min-h-[36px] rounded-full px-2.5 text-xs font-medium ${
                  active
                    ? 'bg-white/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                    : 'text-white/70 hover:bg-white/8 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
