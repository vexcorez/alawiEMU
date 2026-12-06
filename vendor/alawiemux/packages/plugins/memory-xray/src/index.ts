import type {
  EmuPlugin,
  FreezeEntry,
  GuestMemoryBus,
  MemoryScanHit,
  MemoryWidth,
  PluginContext,
  SystemId,
} from '@alawiemux/types';

export type ScanOperator = 'exact' | 'increased' | 'decreased' | 'changed' | 'unchanged';
export type CheatCodeFormat = 'action-replay' | 'gameshark';

function readValue(memory: GuestMemoryBus, address: number, width: MemoryWidth): number {
  if (width === 1) return memory.readU8(address);
  if (width === 2) return memory.readU16(address);
  return memory.readU32(address);
}

function writeValue(
  memory: GuestMemoryBus,
  address: number,
  width: MemoryWidth,
  value: number
): void {
  if (width === 1) {
    memory.writeU8(address, value);
  } else if (width === 2) {
    memory.writeU16(address, value);
  } else {
    memory.writeU32(address, value);
  }
}

export class MemoryXrayPlugin implements EmuPlugin {
  readonly id = 'memory-xray';
  readonly name = 'Memory X-Ray';
  readonly version = '1.0.0';

  private ctx: PluginContext | null = null;
  private candidates: MemoryScanHit[] = [];
  private scanWidth: MemoryWidth = 1;
  private hasBaseline = false;
  private readonly freezes = new Map<number, FreezeEntry>();

  onInit(ctx: PluginContext): void {
    this.ctx = ctx;
  }

  onBeforeFrame(_frameIndex: number, ctx: PluginContext): void {
    for (const entry of this.freezes.values()) {
      if (entry.enabled) {
        writeValue(ctx.memory, entry.address, entry.width, entry.value);
      }
    }
  }

  onDestroy(): void {
    this.candidates = [];
    this.freezes.clear();
    this.hasBaseline = false;
    this.ctx = null;
  }

  getWidth(): MemoryWidth {
    return this.scanWidth;
  }

  getHits(limit = 100): readonly MemoryScanHit[] {
    if (this.ctx === null) {
      return this.candidates.slice(0, limit);
    }
    const mem = this.ctx.memory;
    return this.candidates.slice(0, limit).map((hit) => ({
      address: hit.address,
      value: readValue(mem, hit.address, this.scanWidth),
      previousValue: hit.previousValue,
    }));
  }

  getTotalHitCount(): number {
    return this.candidates.length;
  }

  isBaselineCaptured(): boolean {
    return this.hasBaseline;
  }

  resetScan(): void {
    this.candidates = [];
    this.hasBaseline = false;
  }

  scan(operator: ScanOperator, width: MemoryWidth, targetValue?: number): readonly MemoryScanHit[] {
    if (this.ctx === null) {
      return [];
    }
    const mem = this.ctx.memory;

    if (!this.hasBaseline || width !== this.scanWidth) {
      this.scanWidth = width;
      this.candidates = [];
      const limit = mem.byteLength - width;
      for (let addr = 0; addr <= limit; addr += width) {
        const val = readValue(mem, addr, width);
        if (operator === 'exact' && targetValue !== undefined) {
          if (val === targetValue) {
            this.candidates.push({ address: addr, value: val, previousValue: val });
          }
        } else {
          this.candidates.push({ address: addr, value: val, previousValue: val });
        }
      }
      this.hasBaseline = true;
      this.ctx.emitLog(
        'info',
        `X-Ray baseline scan (${operator}, ${width * 8}-bit): ${this.candidates.length} candidates`
      );
      return this.getHits();
    }

    const narrowed: MemoryScanHit[] = [];
    for (const prev of this.candidates) {
      const current = readValue(mem, prev.address, width);
      let keep = false;
      if (operator === 'exact' && targetValue !== undefined) {
        keep = current === targetValue;
      } else if (operator === 'increased') {
        keep = current > prev.value;
      } else if (operator === 'decreased') {
        keep = current < prev.value;
      } else if (operator === 'changed') {
        keep = current !== prev.value;
      } else if (operator === 'unchanged') {
        keep = current === prev.value;
      }

      if (keep) {
        narrowed.push({ address: prev.address, value: current, previousValue: prev.value });
      }
    }

    this.candidates = narrowed;
    this.ctx.emitLog(
      'info',
      `X-Ray narrowed (${operator}): ${this.candidates.length} matches remaining`
    );
    return this.getHits();
  }

  addFreeze(address: number, width: MemoryWidth, value: number, label?: string): FreezeEntry {
    const entry: FreezeEntry = {
      address,
      width,
      value,
      label: label ?? `0x${address.toString(16).toUpperCase().padStart(4, '0')}`,
      enabled: true,
    };
    this.freezes.set(address, entry);
    if (this.ctx !== null) {
      writeValue(this.ctx.memory, address, width, value);
      this.ctx.emitLog('info', `Locked RAM ${entry.label} = ${value}`);
    }
    return entry;
  }

  toggleFreeze(address: number): void {
    const existing = this.freezes.get(address);
    if (existing !== undefined) {
      this.freezes.set(address, { ...existing, enabled: !existing.enabled });
    }
  }

  removeFreeze(address: number): void {
    this.freezes.delete(address);
  }

  listFreezes(): readonly FreezeEntry[] {
    return Array.from(this.freezes.values());
  }

  exportCheatCodes(format: CheatCodeFormat, systemId: SystemId = 'gba'): string {
    const enabled = this.listFreezes().filter((entry) => entry.enabled);
    if (enabled.length === 0) {
      return '';
    }

    const lines: string[] = [];
    for (const entry of enabled) {
      if (format === 'action-replay') {
        // Action Replay v3 format: [type-byte][24-bit addr] [32-bit value]
        const typePrefix = entry.width === 1 ? '00' : entry.width === 2 ? '01' : '02';
        const addrHex = (entry.address & 0xffffff).toString(16).toUpperCase().padStart(6, '0');
        const valHex = (entry.value >>> 0).toString(16).toUpperCase().padStart(8, '0');
        lines.push(`${typePrefix}${addrHex} ${valHex} ; ${entry.label} (${systemId})`);
      } else {
        // GameShark format: [8-bit command][24-bit addr] [16-bit value]
        const cmdPrefix = entry.width === 1 ? '30' : '80';
        const addrHex = (entry.address & 0xffffff).toString(16).toUpperCase().padStart(6, '0');
        const valHex = (entry.value & 0xffff).toString(16).toUpperCase().padStart(4, '0');
        lines.push(`${cmdPrefix}${addrHex} ${valHex} ; ${entry.label} (${systemId})`);
      }
    }
    return lines.join('\n');
  }
}
