import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { AlawiEMUx } from '@alawiemux/sdk';
import { AlawiPlayer } from './AlawiPlayer';
import type { AlawiPlayerHandle, MountAlawiPlayerOptions } from './types';

export function mountAlawiPlayer(
  container: HTMLElement,
  initialOptions: MountAlawiPlayerOptions = {}
): AlawiPlayerHandle {
  let currentOptions: MountAlawiPlayerOptions = { ...initialOptions };
  let engineRef: AlawiEMUx | null = null;
  const root: Root = createRoot(container);

  const render = () => {
    root.render(
      createElement(AlawiPlayer, {
        ...currentOptions,
        onEngineReady: (engine: AlawiEMUx) => {
          engineRef = engine;
          currentOptions.onEngineReady?.(engine);
        },
      })
    );
  };

  render();

  return {
    update(nextOptions: Partial<MountAlawiPlayerOptions>) {
      currentOptions = { ...currentOptions, ...nextOptions };
      render();
    },
    destroy() {
      root.unmount();
      engineRef = null;
    },
    getEngine() {
      return engineRef;
    },
  };
}
