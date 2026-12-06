import type {
  CartridgeFingerprint,
  EmuPlugin,
  GuestMemoryBus,
  PluginContext,
  SystemId,
} from '@alawiemux/types';

export type PokemonGeneration = 1 | 2 | 3 | 4 | 5;

export interface PartySlotSnapshot {
  readonly slotIndex: number;
  readonly speciesId: number;
  readonly level: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly fainted: boolean;
}

export type SoulLinkEvent =
  | { readonly type: 'party-updated'; readonly party: readonly PartySlotSnapshot[] }
  | {
      readonly type: 'hp-changed';
      readonly slotIndex: number;
      readonly speciesId: number;
      readonly hp: number;
      readonly maxHp: number;
    }
  | { readonly type: 'fainted'; readonly slotIndex: number; readonly speciesId: number }
  | {
      readonly type: 'level-up';
      readonly slotIndex: number;
      readonly speciesId: number;
      readonly level: number;
    }
  | { readonly type: 'linked-encounter'; readonly routeId: number; readonly speciesId: number };

interface GenMemoryLayout {
  readonly generation: PokemonGeneration;
  readonly partyBase: number;
  readonly strideBytes: number;
  readonly speciesOffset: number;
  readonly speciesWidth: 1 | 2;
  readonly levelOffset: number;
  readonly hpOffset: number;
  readonly maxHpOffset: number;
}

const GEN_LAYOUTS: Readonly<Record<string, GenMemoryLayout>> = {
  // Gen 1 (GB WRAM mirror offsets relative to guest RAM base)
  gb: {
    generation: 1,
    partyBase: 0x116b,
    strideBytes: 44,
    speciesOffset: 0,
    speciesWidth: 1,
    levelOffset: 33,
    hpOffset: 1,
    maxHpOffset: 34,
  },
  // Gen 2 (GBC WRAM mirror)
  gbc: {
    generation: 2,
    partyBase: 0x1cd7,
    strideBytes: 48,
    speciesOffset: 0,
    speciesWidth: 1,
    levelOffset: 31,
    hpOffset: 34,
    maxHpOffset: 36,
  },
  // Gen 3 (GBA EWRAM party struct)
  gba: {
    generation: 3,
    partyBase: 0x4360,
    strideBytes: 100,
    speciesOffset: 0,
    speciesWidth: 2,
    levelOffset: 84,
    hpOffset: 86,
    maxHpOffset: 88,
  },
  // Gen 4 / Gen 5 (NDS main RAM party block)
  nds: {
    generation: 4,
    partyBase: 0x0100,
    strideBytes: 236,
    speciesOffset: 8,
    speciesWidth: 2,
    levelOffset: 140,
    hpOffset: 142,
    maxHpOffset: 144,
  },
  // Signal Test built-in demo cartridge party block at 0x0100 (16-byte stride)
  wasm4: {
    generation: 3,
    partyBase: 0x0100,
    strideBytes: 16,
    speciesOffset: 0,
    speciesWidth: 2,
    levelOffset: 2,
    hpOffset: 4,
    maxHpOffset: 6,
  },
};

export interface SoulLinkPluginOptions {
  readonly onEvent?: (event: SoulLinkEvent) => void;
  readonly pollIntervalFrames?: number;
}

export class SoulLinkPlugin implements EmuPlugin {
  readonly id = 'soullink';
  readonly name = 'Soul Link Party Watcher';
  readonly version = '1.0.0';

  private readonly onEvent: ((event: SoulLinkEvent) => void) | undefined;
  private readonly pollIntervalFrames: number;
  private activeSystem: SystemId = 'wasm4';
  private lastParty: PartySlotSnapshot[] = [];
  private lastPollFrame = 0;

  constructor(options: SoulLinkPluginOptions = {}) {
    this.onEvent = options.onEvent;
    this.pollIntervalFrames = options.pollIntervalFrames ?? 15;
  }

  onCoreBoot(fingerprint: CartridgeFingerprint, ctx: PluginContext): void {
    this.activeSystem = fingerprint.systemId;
    this.lastParty = [];
    this.lastPollFrame = 0;
    const layout = GEN_LAYOUTS[this.activeSystem];
    if (layout !== undefined) {
      ctx.emitLog(
        'info',
        `Soul Link watching Gen ${layout.generation} party table at 0x${layout.partyBase.toString(16).toUpperCase()}`
      );
      this.pollParty(ctx);
    }
  }

  onAfterFrame(frameIndex: number, ctx: PluginContext): void {
    if (frameIndex - this.lastPollFrame < this.pollIntervalFrames) {
      return;
    }
    this.lastPollFrame = frameIndex;
    this.pollParty(ctx);
  }

  getParty(): readonly PartySlotSnapshot[] {
    return this.lastParty;
  }

  triggerLinkedEncounter(routeId: number, speciesId: number): void {
    this.onEvent?.({ type: 'linked-encounter', routeId, speciesId });
  }

  private pollParty(ctx: PluginContext): void {
    const layout = GEN_LAYOUTS[this.activeSystem];
    if (layout === undefined) {
      return;
    }

    const nextParty = this.readParty(ctx.memory, layout);
    let changed = nextParty.length !== this.lastParty.length;

    for (let i = 0; i < nextParty.length; i += 1) {
      const cur = nextParty[i];
      const prev = this.lastParty[i];
      if (cur === undefined) continue;

      if (prev === undefined) {
        changed = true;
        continue;
      }

      if (cur.hp !== prev.hp) {
        changed = true;
        this.onEvent?.({
          type: 'hp-changed',
          slotIndex: cur.slotIndex,
          speciesId: cur.speciesId,
          hp: cur.hp,
          maxHp: cur.maxHp,
        });
        ctx.emitLog(
          'info',
          `Slot ${cur.slotIndex + 1} (#${cur.speciesId}) HP ${prev.hp} -> ${cur.hp}/${cur.maxHp}`
        );
      }

      if (!prev.fainted && cur.fainted) {
        changed = true;
        this.onEvent?.({ type: 'fainted', slotIndex: cur.slotIndex, speciesId: cur.speciesId });
        ctx.emitLog(
          'warn',
          `Soul Link alert: Slot ${cur.slotIndex + 1} (#${cur.speciesId}) fainted`
        );
      }

      if (cur.level > prev.level) {
        changed = true;
        this.onEvent?.({
          type: 'level-up',
          slotIndex: cur.slotIndex,
          speciesId: cur.speciesId,
          level: cur.level,
        });
      }
    }

    if (changed) {
      this.lastParty = nextParty;
      this.onEvent?.({ type: 'party-updated', party: nextParty });
    }
  }

  private readParty(memory: GuestMemoryBus, layout: GenMemoryLayout): PartySlotSnapshot[] {
    const slots: PartySlotSnapshot[] = [];
    for (let i = 0; i < 6; i += 1) {
      const base = layout.partyBase + i * layout.strideBytes;
      if (base + layout.strideBytes > memory.byteLength) {
        break;
      }
      const speciesId =
        layout.speciesWidth === 1
          ? memory.readU8(base + layout.speciesOffset)
          : memory.readU16(base + layout.speciesOffset);
      if (speciesId === 0 || speciesId === 0xffff) {
        continue;
      }
      const level = memory.readU8(base + layout.levelOffset);
      const hp = memory.readU16(base + layout.hpOffset);
      const maxHp = Math.max(hp, memory.readU16(base + layout.maxHpOffset));
      slots.push({
        slotIndex: i,
        speciesId,
        level,
        hp,
        maxHp,
        fainted: maxHp > 0 && hp === 0,
      });
    }
    return slots;
  }
}

const GEN3_GROWTH_BLOCK_ORDER = [
  0, 0, 0, 0, 0, 0,
  1, 1, 2, 2, 2, 3,
  1, 1, 2, 2, 2, 3,
  1, 1, 2, 3, 2, 3,
] as const;

function readU16LE(buf: Uint8Array, off: number): number {
  return (buf[off] ?? 0) | ((buf[off + 1] ?? 0) << 8);
}

function readU16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] ?? 0) << 8) | (buf[off + 1] ?? 0);
}

function readU32LE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] ?? 0) |
      ((buf[off + 1] ?? 0) << 8) |
      ((buf[off + 2] ?? 0) << 16) |
      ((buf[off + 3] ?? 0) << 24)) >>>
    0
  );
}

function decodeGen3GrowthSpecies(heap: Uint8Array, off: number): number {
  const pid = readU32LE(heap, off);
  const otId = readU32LE(heap, off + 4);
  if (pid === 0 && otId === 0) return 0;
  const key = (pid ^ otId) >>> 0;
  const gBlock = GEN3_GROWTH_BLOCK_ORDER[pid % 24] ?? 0;
  const encryptedWord = readU32LE(heap, off + 32 + gBlock * 12);
  const rawSpecies = (encryptedWord ^ key) & 0xffff;
  if (rawSpecies < 1 || rawSpecies > 440) return 0;
  return rawSpecies >= 277 && rawSpecies <= 411 ? rawSpecies - 25 : rawSpecies;
}

function decodeNdsBlockASpecies(heap: Uint8Array, off: number): number {
  const pid = readU32LE(heap, off);
  const checksum = readU16LE(heap, off + 6);
  if (pid === 0 && checksum === 0) return 0;
  const shift = ((pid >>> 13) & 31) % 24;
  const aBlock = GEN3_GROWTH_BLOCK_ORDER[shift] ?? 0;
  let seed = checksum >>> 0;
  const targetSteps = aBlock * 16 + 1;
  for (let s = 0; s < targetSteps; s += 1) {
    seed = (Math.imul(seed, 0x41c64e6d) + 0x6073) >>> 0;
  }
  const encryptedSpecies = readU16LE(heap, off + 8 + aBlock * 32);
  const speciesId = (encryptedSpecies ^ (seed >>> 16)) & 0xffff;
  return speciesId >= 1 && speciesId <= 649 ? speciesId : 0;
}

/**
 * Reads up to 6 Pokemon party slots directly from an Emscripten core system RAM / HEAPU8 buffer
 * for live Soul Link syncing without blocking the emulation loop.
 */
export function readPokemonPartyFromHeap(
  heap: Uint8Array,
  systemId: SystemId,
  candidateOffsets?: readonly number[],
  strideOverride?: number
): readonly PartySlotSnapshot[] {
  const layout = GEN_LAYOUTS[systemId];
  const stride = strideOverride ?? layout?.strideBytes ?? 100;
  const rawOffsets =
    candidateOffsets && candidateOffsets.length > 0
      ? candidateOffsets
      : layout
        ? [layout.partyBase]
        : [];

  const expandedOffsets: number[] = [];
  for (const raw of rawOffsets) {
    expandedOffsets.push(raw);
    // Normalize physical NDS/GBA bus addresses when given a zero-based system RAM slice
    if (raw >= 0x02000000 && raw < 0x03000000) {
      expandedOffsets.push(raw - 0x02000000);
    } else if (raw >= 0x03000000 && raw < 0x04000000) {
      expandedOffsets.push(raw - 0x03000000);
    }
  }

  for (const base of expandedOffsets) {
    if (base < 0 || base + stride > heap.byteLength) continue;
    const slots: PartySlotSnapshot[] = [];
    for (let i = 0; i < 6; i += 1) {
      const off = base + i * stride;
      if (off + stride > heap.byteLength) break;

      let sp = 0;
      let lv = 0;
      let hp = 0;
      let maxHp = 0;

      if (stride === 100) {
        sp = decodeGen3GrowthSpecies(heap, off);
        lv = heap[off + 84] ?? 0;
        hp = readU16LE(heap, off + 86);
        maxHp = readU16LE(heap, off + 88);
      } else if (stride === 236) {
        sp = decodeNdsBlockASpecies(heap, off);
        lv = heap[off + 0x8c] ?? 0;
        hp = readU16LE(heap, off + 0x8e);
        maxHp = readU16LE(heap, off + 0x90);
      } else if (stride === 48) {
        sp = heap[off] ?? 0;
        lv = heap[off + 31] ?? 0;
        hp = readU16BE(heap, off + 34);
        maxHp = readU16BE(heap, off + 36);
      } else {
        sp = heap[off] ?? 0;
        lv = heap[off + 33] ?? 0;
        hp = readU16BE(heap, off + 1);
        maxHp = readU16BE(heap, off + 34);
      }

      if (sp > 0 && sp <= 721 && lv > 0 && lv <= 100 && maxHp > 0 && maxHp <= 999 && hp <= maxHp) {
        slots.push({
          slotIndex: i,
          speciesId: sp,
          level: lv,
          hp,
          maxHp,
          fainted: hp === 0,
        });
      }
    }
    if (slots.length > 0) {
      return slots;
    }
  }

  return [];
}
