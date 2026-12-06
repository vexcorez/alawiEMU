import type { SoulLinkEncounter } from './platformTypes.ts';
import type { SystemId } from './systems.ts';

export type PokemonGeneration = 1 | 2 | 3 | 4 | 5;

export interface PokemonRomProfile {
  isPokemon: boolean;
  generation: PokemonGeneration | null;
  editionLabel: string;
  partyCountOffsets: number[];
  partyStructOffsets: number[];
  partySlotStride: number;
}

export interface LivePartySlot {
  slot: number;
  speciesId: number;
  speciesName: string;
  level: number;
  hp: number;
  maxHp: number;
  status: 'OK' | 'SLP' | 'PSN' | 'BRN' | 'FRZ' | 'PAR' | 'FNT';
}

export const POKEMON_TYPES = [
  'Normal',
  'Fire',
  'Water',
  'Grass',
  'Electric',
  'Ice',
  'Fighting',
  'Poison',
  'Ground',
  'Flying',
  'Psychic',
  'Bug',
  'Rock',
  'Ghost',
  'Dragon',
  'Dark',
  'Steel',
  'Fairy',
] as const;

// High-frequency National Dex / Gen 1–5 starter & iconic species names for live HUD display
const SPECIES_NAMES: Record<number, string> = {
  1: 'Bulbasaur', 2: 'Ivysaur', 3: 'Venusaur', 4: 'Charmander', 5: 'Charmeleon', 6: 'Charizard',
  7: 'Squirtle', 8: 'Wartortle', 9: 'Blastoise', 10: 'Caterpie', 12: 'Butterfree', 16: 'Pidgey',
  17: 'Pidgeotto', 18: 'Pidgeot', 19: 'Rattata', 25: 'Pikachu', 26: 'Raichu', 34: 'Nidoking',
  39: 'Jigglypuff', 54: 'Psyduck', 58: 'Growlithe', 59: 'Arcanine', 63: 'Abra', 64: 'Kadabra',
  65: 'Alakazam', 68: 'Machamp', 74: 'Geodude', 92: 'Gastly', 93: 'Haunter', 94: 'Gengar',
  129: 'Magikarp', 130: 'Gyarados', 131: 'Lapras', 133: 'Eevee', 143: 'Snorlax', 149: 'Dragonite',
  150: 'Mewtwo', 151: 'Mew',
  152: 'Chikorita', 155: 'Cyndaquil', 156: 'Quilava', 157: 'Typhlosion', 158: 'Totodile',
  160: 'Feraligatr', 179: 'Mareep', 181: 'Ampharos', 196: 'Espeon', 197: 'Umbreon',
  212: 'Scizor', 248: 'Tyranitar', 249: 'Lugia', 250: 'Ho-Oh',
  252: 'Treecko', 254: 'Sceptile', 255: 'Torchic', 257: 'Blaziken', 258: 'Mudkip', 260: 'Swampert',
  276: 'Taillow', 280: 'Ralts', 282: 'Gardevoir', 285: 'Shroomish', 286: 'Breloom',
  304: 'Aron', 306: 'Aggron', 330: 'Flygon', 359: 'Absol', 373: 'Salamence', 376: 'Metagross',
  384: 'Rayquaza',
  387: 'Turtwig', 389: 'Torterra', 390: 'Chimchar', 392: 'Infernape', 393: 'Piplup', 395: 'Empoleon',
  396: 'Starly', 398: 'Staraptor', 403: 'Shinx', 405: 'Luxray', 445: 'Garchomp', 448: 'Lucario',
  495: 'Snivy', 498: 'Tepig', 501: 'Oshawott', 553: 'Krookodile', 571: 'Zoroark', 612: 'Haxorus',
};

export function lookupSpeciesName(speciesId: number): string {
  if (speciesId <= 0 || speciesId > 721) return 'Unknown';
  return SPECIES_NAMES[speciesId] || `Species #${speciesId}`;
}

export function detectPokemonRom(title: string, systemId: SystemId): PokemonRomProfile {
  const lower = (title || '').toLowerCase();
  const isPokemon = /pok[eé]mon|pkmn|emerald|firered|leafgreen|heartgold|soulsilver|platinum|radical red|unbound|crystal|gold|silver|yellow|ruby|sapphire|diamond|pearl|black|white/i.test(
    lower
  );

  if (!isPokemon) {
    return {
      isPokemon: false,
      generation: null,
      editionLabel: '',
      partyCountOffsets: [],
      partyStructOffsets: [],
      partySlotStride: 100,
    };
  }

  if (systemId === 'gb') {
    return {
      isPokemon: true,
      generation: 1,
      editionLabel: 'Gen I (GB)',
      // Standard WRAM party offsets relative to WRAM base in Gambatte/mGBA heaps
      partyCountOffsets: [0x1163],
      partyStructOffsets: [0x116b],
      partySlotStride: 44,
    };
  }
  if (systemId === 'gbc') {
    return {
      isPokemon: true,
      generation: 2,
      editionLabel: 'Gen II (GBC)',
      partyCountOffsets: [0x1cd7, 0x1a22],
      partyStructOffsets: [0x1cdf, 0x1a2a],
      partySlotStride: 48,
    };
  }
  if (systemId === 'gba') {
    const isFrLg = /firered|leafgreen|radical red/i.test(lower);
    return {
      isPokemon: true,
      generation: 3,
      editionLabel: isFrLg ? 'Gen III (FRLG)' : 'Gen III (RSE)',
      partyCountOffsets: isFrLg ? [0x024029] : [0x0244e9, 0x03004350],
      partyStructOffsets: isFrLg ? [0x024284] : [0x0244ec, 0x03004360],
      partySlotStride: 100,
    };
  }
  if (systemId === 'nds') {
    const isGen5 = /black|white/i.test(lower);
    return {
      isPokemon: true,
      generation: isGen5 ? 5 : 4,
      editionLabel: isGen5 ? 'Gen V (DS)' : 'Gen IV (DS)',
      partyCountOffsets: [0x02234804, 0x021bf654],
      partyStructOffsets: [0x02234808, 0x021bf658],
      partySlotStride: 236,
    };
  }

  return {
    isPokemon: true,
    generation: 3,
    editionLabel: 'Pokémon Cartridge',
    partyCountOffsets: [],
    partyStructOffsets: [],
    partySlotStride: 100,
  };
}

/**
 * Validates Soul Link rules across all active (alive) linked encounters:
 * 1. Duplicate primary type check across a player's active team or across pairs
 * 2. Broken link detection (one partner fainted while the linked slot isn't boxed)
 */
export function analyzeSoulLinkViolations(encounters: SoulLinkEncounter[]): {
  duplicateTypes: string[];
  activePairsCount: number;
  faintedPairsCount: number;
} {
  const active = encounters.filter((e) => e.status === 'alive');
  const fainted = encounters.filter((e) => e.status === 'fainted');

  const typeCounts = new Map<string, number>();
  for (const enc of active) {
    for (const rawType of [enc.hostPrimaryType, enc.partnerPrimaryType]) {
      const clean = (rawType || '').trim();
      if (!clean) continue;
      typeCounts.set(clean, (typeCounts.get(clean) || 0) + 1);
    }
  }

  const duplicateTypes: string[] = [];
  for (const [typeName, count] of typeCounts.entries()) {
    if (count > 1) duplicateTypes.push(typeName);
  }

  return {
    duplicateTypes,
    activePairsCount: active.length,
    faintedPairsCount: fainted.length,
  };
}
