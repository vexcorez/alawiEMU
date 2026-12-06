import { FramePresenter } from '@alawiemux/renderer';
import type { FastForwardSpeed, ShaderId } from '@alawiemux/types';
import { SignalTestCore } from './demo-cartridge';
import {
  detectTransportMode,
  type WorkerInboundMessage,
  type WorkerOutboundMessage,
} from './worker-protocol';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;
const FRAME_BUDGET_MS = 16.667;

let presenter: FramePresenter | null = null;
let core: SignalTestCore | null = null;
let running = false;
let timerId: ReturnType<typeof setTimeout> | null = null;

let sharedInputWords: Int32Array | null = null;
let sharedRamBytes: Uint8Array | null = null;
let fallbackInputMask = 0;
let fallbackTouchActive = false;
let fallbackTouchX = 0;
let fallbackTouchY = 0;

let maxRewindFrames = 300;
let maxFrameSkip: 0 | 1 | 2 = 0;
let consecutiveSkipped = 0;
let speedMultiplier: FastForwardSpeed = 1;
const rewindRing: Uint8Array[] = [];
let frameCounter = 0;
let fpsWindowStart = 0;
let fpsWindowFrames = 0;
let currentFps = 0;
let smoothedFrameMs = 0;
let activeShader: ShaderId = 'sharp-integer';

function post(msg: WorkerOutboundMessage, transfer?: Transferable[]): void {
  if (transfer !== undefined && transfer.length > 0) {
    workerScope.postMessage(msg, transfer);
  } else {
    workerScope.postMessage(msg);
  }
}

function readCurrentInput(): {
  mask: number;
  touchActive: boolean;
  touchX: number;
  touchY: number;
} {
  if (sharedInputWords !== null) {
    return {
      mask: Atomics.load(sharedInputWords, 0),
      touchActive: Atomics.load(sharedInputWords, 3) === 1,
      touchX: Atomics.load(sharedInputWords, 4) / 10000,
      touchY: Atomics.load(sharedInputWords, 5) / 10000,
    };
  }
  return {
    mask: fallbackInputMask,
    touchActive: fallbackTouchActive,
    touchX: fallbackTouchX,
    touchY: fallbackTouchY,
  };
}

function executeSingleFrame(emitAudio: boolean, forcePresent = false): void {
  if (core === null || presenter === null) {
    return;
  }

  const startMs = performance.now();
  const input = readCurrentInput();
  let audioPcm = core.stepFrame(input.mask, input.touchActive, input.touchX, input.touchY);

  for (let s = 1; s < speedMultiplier; s += 1) {
    audioPcm = core.stepFrame(input.mask, input.touchActive, input.touchX, input.touchY);
  }

  // Adaptive auto frame-skip (0-2 frames): skip GPU presentation while keeping CPU and audio at 100%.
  const overBudget = smoothedFrameMs > FRAME_BUDGET_MS && maxFrameSkip > 0;
  const shouldSkipPresent = !forcePresent && overBudget && consecutiveSkipped < maxFrameSkip;
  if (shouldSkipPresent) {
    consecutiveSkipped += 1;
  } else {
    consecutiveSkipped = 0;
    presenter.present(core.framebuffer, core.width, core.height);
  }

  const elapsedMs = performance.now() - startMs;

  frameCounter += 1;
  smoothedFrameMs = smoothedFrameMs === 0 ? elapsedMs : smoothedFrameMs * 0.85 + elapsedMs * 0.15;

  if (fpsWindowStart === 0) {
    fpsWindowStart = startMs;
  }
  fpsWindowFrames += 1;
  const windowDelta = startMs - fpsWindowStart;
  if (windowDelta >= 250) {
    currentFps = (fpsWindowFrames * 1000) / windowDelta;
    fpsWindowStart = startMs;
    fpsWindowFrames = 0;
  }

  if (frameCounter % 4 === 0 && maxRewindFrames > 0) {
    rewindRing.push(core.serializeState());
    while (rewindRing.length > maxRewindFrames) {
      rewindRing.shift();
    }
  }

  if (sharedRamBytes !== null) {
    sharedRamBytes.set(core.ram);
  }

  const shouldEmitTelemetry = frameCounter % 4 === 0 || !running;
  const shouldTransferAudio = emitAudio && audioPcm.length > 0;

  if (shouldEmitTelemetry || shouldTransferAudio) {
    const transfers: Transferable[] = [];
    let ramSnapshot: Uint8Array | undefined;
    if (shouldEmitTelemetry && sharedRamBytes === null) {
      ramSnapshot = core.ram.slice();
      transfers.push(ramSnapshot.buffer);
    }

    let audioCopy: Float32Array | undefined;
    if (shouldTransferAudio) {
      audioCopy = audioPcm.slice();
      transfers.push(audioCopy.buffer);
    }

    post(
      {
        type: 'frame-telemetry',
        fps: currentFps,
        frameTimeMs: smoothedFrameMs,
        frameCount: frameCounter,
        rewindFramesBuffered: rewindRing.length,
        sramDirty: core.isSramDirty(),
        guestRamBytes: core.ram.byteLength,
        ...(ramSnapshot !== undefined ? { ramSnapshot } : {}),
        ...(audioCopy !== undefined ? { audioPcm: audioCopy } : {}),
      },
      transfers
    );
  }
}

let nextFrameDeadlineMs = 0;

function scheduleNextFrame(): void {
  if (!running) {
    return;
  }
  const now = performance.now();
  if (nextFrameDeadlineMs === 0 || now - nextFrameDeadlineMs > FRAME_BUDGET_MS * 4) {
    nextFrameDeadlineMs = now;
  }
  executeSingleFrame(true);
  nextFrameDeadlineMs += FRAME_BUDGET_MS;
  const delayMs = Math.max(0, nextFrameDeadlineMs - performance.now());
  timerId = setTimeout(scheduleNextFrame, delayMs);
}

function stopLoop(): void {
  running = false;
  nextFrameDeadlineMs = 0;
  if (timerId !== null) {
    clearTimeout(timerId);
    timerId = null;
  }
}

async function handleMessage(msg: WorkerInboundMessage): Promise<void> {
  try {
    if (msg.type === 'init') {
      activeShader = msg.shader;
      maxRewindFrames = msg.maxRewindFrames;
      maxFrameSkip = msg.maxFrameSkip;
      consecutiveSkipped = 0;
      if (
        msg.sharedInputBuffer !== null &&
        typeof SharedArrayBuffer !== 'undefined' &&
        msg.sharedInputBuffer instanceof SharedArrayBuffer
      ) {
        sharedInputWords = new Int32Array(msg.sharedInputBuffer, 0, 6);
      }
      if (
        msg.sharedRamBuffer !== null &&
        typeof SharedArrayBuffer !== 'undefined' &&
        msg.sharedRamBuffer instanceof SharedArrayBuffer
      ) {
        sharedRamBytes = new Uint8Array(msg.sharedRamBuffer);
      }

      presenter?.destroy();
      presenter = await FramePresenter.create({
        surface: msg.canvas,
        shader: activeShader,
        preferWebGpu: msg.preferWebGpu,
        watermark: msg.watermark,
      });

      post({
        type: 'ready',
        rendererBackend: presenter.backend,
        transportMode: detectTransportMode(),
      });
      return;
    }

    if (msg.type === 'boot') {
      stopLoop();
      rewindRing.length = 0;
      frameCounter = 0;
      consecutiveSkipped = 0;
      fpsWindowStart = 0;
      fpsWindowFrames = 0;
      currentFps = 0;
      smoothedFrameMs = 0;

      core = new SignalTestCore(msg.systemId);
      if (msg.initialSram !== null && msg.initialSram.byteLength > 0) {
        const len = Math.min(core.sram.byteLength, msg.initialSram.byteLength);
        core.sram.set(msg.initialSram.subarray(0, len));
      }
      presenter?.triggerBootSplash();
      if (presenter !== null) {
        presenter.present(core.framebuffer, core.width, core.height);
      }
      if (sharedRamBytes !== null) {
        sharedRamBytes.set(core.ram);
      }
      executeSingleFrame(false, true);
      return;
    }

    if (msg.type === 'start') {
      if (core !== null && !running) {
        running = true;
        fpsWindowStart = performance.now();
        fpsWindowFrames = 0;
        scheduleNextFrame();
      }
      return;
    }

    if (msg.type === 'pause') {
      stopLoop();
      return;
    }

    if (msg.type === 'step') {
      stopLoop();
      executeSingleFrame(false, true);
      return;
    }

    if (msg.type === 'reset') {
      if (core !== null) {
        core.reset();
        frameCounter = 0;
        consecutiveSkipped = 0;
        rewindRing.length = 0;
        presenter?.triggerBootSplash();
        if (presenter !== null) {
          presenter.present(core.framebuffer, core.width, core.height);
        }
        executeSingleFrame(false, true);
      }
      return;
    }

    if (msg.type === 'set-input') {
      fallbackInputMask = msg.mask;
      fallbackTouchActive = msg.touchActive;
      fallbackTouchX = msg.touchX;
      fallbackTouchY = msg.touchY;
      return;
    }

    if (msg.type === 'set-shader') {
      activeShader = msg.shader;
      presenter?.setShader(msg.shader);
      if (core !== null && presenter !== null) {
        presenter.present(core.framebuffer, core.width, core.height);
      }
      return;
    }

    if (msg.type === 'set-perf') {
      maxFrameSkip = msg.maxFrameSkip;
      maxRewindFrames = msg.maxRewindFrames;
      if (maxRewindFrames === 0) {
        rewindRing.length = 0;
      } else {
        while (rewindRing.length > maxRewindFrames) {
          rewindRing.shift();
        }
      }
      return;
    }

    if (msg.type === 'set-speed') {
      speedMultiplier = msg.speed;
      return;
    }

    if (msg.type === 'set-watermark') {
      presenter?.setWatermark(msg.mode);
      if (core !== null && presenter !== null) {
        presenter.present(core.framebuffer, core.width, core.height);
      }
      return;
    }

    if (msg.type === 'resize') {
      presenter?.resize(msg.width, msg.height);
      if (core !== null && presenter !== null) {
        presenter.present(core.framebuffer, core.width, core.height);
      }
      return;
    }

    if (msg.type === 'write-ram') {
      if (
        core !== null &&
        msg.address >= 0 &&
        msg.address + msg.bytes.byteLength <= core.ram.byteLength
      ) {
        core.ram.set(msg.bytes, msg.address);
        if (sharedRamBytes !== null) {
          sharedRamBytes.set(msg.bytes, msg.address);
        }
      }
      return;
    }

    if (msg.type === 'request-save-state') {
      const payload = core !== null ? core.serializeState() : new Uint8Array(0);
      post(
        { type: 'save-state-reply', requestId: msg.requestId, payload, frameCount: frameCounter },
        [payload.buffer]
      );
      return;
    }

    if (msg.type === 'load-save-state') {
      if (core !== null) {
        core.deserializeState(msg.payload);
        if (presenter !== null) {
          presenter.present(core.framebuffer, core.width, core.height);
        }
        executeSingleFrame(false);
      }
      return;
    }

    if (msg.type === 'request-sram') {
      const payload = core !== null ? core.sram.slice() : new Uint8Array(0);
      core?.clearSramDirty();
      post({ type: 'sram-reply', requestId: msg.requestId, payload }, [payload.buffer]);
      return;
    }

    if (msg.type === 'load-sram') {
      if (core !== null) {
        const len = Math.min(core.sram.byteLength, msg.payload.byteLength);
        core.sram.set(msg.payload.subarray(0, len));
      }
      return;
    }

    if (msg.type === 'rewind-step') {
      if (core !== null && rewindRing.length > 0) {
        const prev = rewindRing.pop();
        if (prev !== undefined) {
          core.deserializeState(prev);
          if (presenter !== null) {
            presenter.present(core.framebuffer, core.width, core.height);
          }
          executeSingleFrame(false);
        }
      }
      return;
    }

    if (msg.type === 'destroy') {
      stopLoop();
      presenter?.destroy();
      presenter = null;
      core = null;
      rewindRing.length = 0;
    }
  } catch (err) {
    post({
      type: 'error',
      code: 'WORKER_FAULT',
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

workerScope.onmessage = (event: MessageEvent<WorkerInboundMessage>) => {
  void handleMessage(event.data);
};
