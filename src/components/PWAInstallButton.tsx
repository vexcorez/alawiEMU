import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../lib/usePWAInstall';
import { TactileButton } from './MotionPrimitives';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <TactileButton
        type="button"
        onClick={handleClick}
        aria-label="Install alawiEMU app"
        className={`inline-flex items-center gap-2 rounded-lg border border-white/10 dark:border-white/10 border-neutral-300 bg-transparent hover:bg-neutral-200/60 dark:hover:bg-[#21242A] text-neutral-900 dark:text-[#F4F4F5] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-1.5 text-xs min-h-[36px]' : 'px-4 py-2 text-sm min-h-[44px]'
        }`}
      >
        {isIOS ? <Smartphone className="w-4 h-4 shrink-0" /> : <Download className="w-4 h-4 shrink-0" />}
        <span>{isIOS ? 'Add to Home Screen' : 'Install PWA'}</span>
      </TactileButton>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#14161C] border border-neutral-200 dark:border-white/10 p-6 text-neutral-900 dark:text-[#F4F4F5]">
            <div className="flex items-start justify-between gap-4">
              <h2 id="pwa-install-title" className="text-lg font-display font-bold">
                Install alawiEMU as an App
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-[#21242A] text-neutral-600 dark:text-neutral-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
              Running alawiEMU in standalone mode hides browser chrome, expands mobile gamepad room, and caches your emulator cores offline.
            </p>
            <ol className="mt-4 space-y-2.5 text-sm text-neutral-800 dark:text-neutral-200">
              {isIOS ? (
                <>
                  <li>1. Tap the <strong>Share</strong> icon in Safari&apos;s bottom bar.</li>
                  <li>2. Scroll down and select <strong>Add to Home Screen</strong>.</li>
                  <li>3. Tap <strong>Add</strong> to launch alawiEMU full-screen.</li>
                </>
              ) : (
                <>
                  <li>1. Open your browser menu or click the install icon in the address bar.</li>
                  <li>2. Choose <strong>Install alawiEMU</strong> or <strong>Add to Home Screen</strong>.</li>
                  <li>3. Launch alawiEMU offline anytime from your app drawer or dock.</li>
                </>
              )}
            </ol>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#F97316] hover:bg-[#B83817] text-[#08090B] text-sm font-medium transition-colors cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg bg-[#14161C] border border-amber-500/50 px-3 py-2 text-xs font-medium text-amber-300"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline mode active: saves queued locally for alawiEMU Cloud Sync</span>
    </div>
  );
};
