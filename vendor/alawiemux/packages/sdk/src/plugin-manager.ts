import type {
  CartridgeFingerprint,
  EmuPlugin,
  GuestMemoryBus,
  PluginContext,
  PluginLogEntry,
  RuntimeTelemetry,
} from '@alawiemux/types';

export interface PluginManagerHost {
  readonly memory: GuestMemoryBus;
  getFingerprint(): CartridgeFingerprint | null;
  getTelemetry(): RuntimeTelemetry;
  getInputMask(): number;
  setInputOverride(mask: number | null): void;
  onLog(entry: PluginLogEntry): void;
}

export class PluginManager {
  private readonly host: PluginManagerHost;
  private readonly plugins = new Map<string, EmuPlugin>();
  private readonly contexts = new Map<string, PluginContext>();
  private readonly logs: PluginLogEntry[] = [];
  private logSeq = 1;

  constructor(host: PluginManagerHost) {
    this.host = host;
  }

  async register(plugin: EmuPlugin): Promise<void> {
    if (this.plugins.has(plugin.id)) {
      await this.unregister(plugin.id);
    }

    const ctx: PluginContext = {
      memory: this.host.memory,
      getFingerprint: () => this.host.getFingerprint(),
      getTelemetry: () => this.host.getTelemetry(),
      getInputMask: () => this.host.getInputMask(),
      setInputOverride: (mask) => this.host.setInputOverride(mask),
      emitLog: (level, message) => {
        const entry: PluginLogEntry = {
          id: `log-${this.logSeq++}`,
          pluginId: plugin.id,
          level,
          message,
          timestampMs: Date.now(),
        };
        this.logs.push(entry);
        if (this.logs.length > 200) {
          this.logs.shift();
        }
        this.host.onLog(entry);
      },
    };

    this.plugins.set(plugin.id, plugin);
    this.contexts.set(plugin.id, ctx);

    await plugin.onInit?.(ctx);
    ctx.emitLog('info', `Initialized plugin ${plugin.name} (${plugin.version})`);

    const activeFingerprint = this.host.getFingerprint();
    if (activeFingerprint !== null) {
      await plugin.onCoreBoot?.(activeFingerprint, ctx);
    }
  }

  async unregister(pluginId: string): Promise<void> {
    const plugin = this.plugins.get(pluginId);
    const ctx = this.contexts.get(pluginId);
    if (plugin !== undefined && ctx !== undefined) {
      await plugin.onDestroy?.(ctx);
    }
    this.plugins.delete(pluginId);
    this.contexts.delete(pluginId);
  }

  async notifyCoreBoot(fingerprint: CartridgeFingerprint): Promise<void> {
    for (const [id, plugin] of this.plugins.entries()) {
      const ctx = this.contexts.get(id);
      if (ctx !== undefined) {
        await plugin.onCoreBoot?.(fingerprint, ctx);
      }
    }
  }

  notifyBeforeFrame(frameIndex: number): void {
    for (const [id, plugin] of this.plugins.entries()) {
      const ctx = this.contexts.get(id);
      if (ctx !== undefined) {
        plugin.onBeforeFrame?.(frameIndex, ctx);
      }
    }
  }

  notifyAfterFrame(frameIndex: number): void {
    for (const [id, plugin] of this.plugins.entries()) {
      const ctx = this.contexts.get(id);
      if (ctx !== undefined) {
        plugin.onAfterFrame?.(frameIndex, ctx);
      }
    }
  }

  filterInputPoll(inputMask: number, frameIndex: number): number {
    let nextMask = inputMask;
    for (const [id, plugin] of this.plugins.entries()) {
      const ctx = this.contexts.get(id);
      if (ctx !== undefined && plugin.onInputPoll !== undefined) {
        nextMask = plugin.onInputPoll(nextMask, frameIndex, ctx);
      }
    }
    return nextMask;
  }

  async notifySramChanged(sram: Uint8Array, sha256: string): Promise<void> {
    for (const [id, plugin] of this.plugins.entries()) {
      const ctx = this.contexts.get(id);
      if (ctx !== undefined) {
        await plugin.onSramChanged?.(sram, sha256, ctx);
      }
    }
  }

  listPlugins(): readonly EmuPlugin[] {
    return Array.from(this.plugins.values());
  }

  getLogs(): readonly PluginLogEntry[] {
    return this.logs;
  }

  async destroyAll(): Promise<void> {
    for (const id of Array.from(this.plugins.keys())) {
      await this.unregister(id);
    }
  }
}
