import React from 'react';
import { Home, RotateCcw } from 'lucide-react';
import { DEFAULT_COMPANION_CONFIG } from '../lib/platformTypes';
import { DinoSprite } from './DinoSprite';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Unexpected runtime error occurred.';
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown) {
    console.error('alawiEMU UI error boundary:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[100dvh] bg-[#0C0D10] text-[#F4F4F5] flex items-center justify-center px-4 py-12">
        <div className="bento-tile max-w-md w-full p-7 text-center space-y-5 bg-[#14161C]">
          <div className="mx-auto w-24 h-24 rounded-2xl border border-white/10 bg-[#0E1015] flex items-center justify-center">
            <DinoSprite config={DEFAULT_COMPANION_CONFIG} mood="sweating" size={68} showBackground />
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-[#F97316]/35 bg-[#F97316]/10 text-[11px] font-semibold text-[#F97316]">
              Early Beta · Crash Recovery
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Cartridge View Crashed
            </h1>
            <p className="text-xs text-[#A1A1AA] leading-relaxed break-words">
              {this.state.message}
            </p>
            <p className="text-[11px] text-[#71717A]">
              Local IndexedDB saves and synced Cloud Vault data remain untouched.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-[#08090B] text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reload App</span>
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = '/';
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-white/10 bg-[#181A20] hover:border-[#F97316] text-xs font-semibold cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Return Home</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
