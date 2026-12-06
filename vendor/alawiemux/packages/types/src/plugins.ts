import type { GuestMemoryBus } from './memory';
import type {
  EngineError,
  EngineState,
  RuntimeTelemetry,
  SaveStateSlot,
  ShaderId,
} from './runtime';
import type { CartridgeFingerprint } from './systems';

export interface PluginLogEntry {
  readonly id: string;
  readonly pluginId: string;
  readonly level: 'info' | 'warn' | 'error';
  readonly message: string;
  readonly timestampMs: number;
}

export interface PluginContext {
  readonly memory: GuestMemoryBus;
  getFingerprint(): CartridgeFingerprint | null;
  getTelemetry(): RuntimeTelemetry;
  emitLog(level: 'info' | 'warn' | 'error', message: string): void;
  getInputMask(): number;
  setInputOverride(mask: number | null): void;
}

export interface EmuPlugin {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  onInit?(ctx: PluginContext): void | Promise<void>;
  onCoreBoot?(fingerprint: CartridgeFingerprint, ctx: PluginContext): void | Promise<void>;
  onBeforeFrame?(frameIndex: number, ctx: PluginContext): void;
  onAfterFrame?(frameIndex: number, ctx: PluginContext): void;
  onSramChanged?(sram: Uint8Array, sha256: string, ctx: PluginContext): void | Promise<void>;
  onInputPoll?(inputMask: number, frameIndex: number, ctx: PluginContext): number;
  onDestroy?(ctx: PluginContext): void | Promise<void>;
}

export interface EmuEventMap {
  stateChange: { readonly state: EngineState; readonly previous: EngineState };
  telemetry: RuntimeTelemetry;
  cartridgeLoaded: CartridgeFingerprint;
  saveStateWritten: SaveStateSlot;
  sramFlushed: { readonly sha256: string; readonly byteLength: number; readonly reason: string };
  shaderChanged: { readonly shader: ShaderId };
  pluginLog: PluginLogEntry;
  error: EngineError;
}

export type EmuEventName = keyof EmuEventMap;

export interface SramCloudAdapter {
  upload(cartridgeSha256: string, sramSha256: string, data: Uint8Array): Promise<void>;
  download?(cartridgeSha256: string): Promise<Uint8Array | null>;
}

export interface NetplaySignalMessage {
  readonly type: 'offer' | 'answer' | 'ice';
  readonly payload: string;
  readonly peerId: string;
}

export interface NetplaySignalingAdapter {
  send(message: NetplaySignalMessage): void | Promise<void>;
  onMessage(handler: (message: NetplaySignalMessage) => void): () => void;
}
