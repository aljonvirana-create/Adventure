// Typed normal & rare loot drop tables for chopping, mining, farming berries, and fishing.

export type DropSource = 'tree' | 'rock' | 'bush' | 'fish';
export type WeaponRarity = 'Special' | 'Rare' | 'Relic';

export interface WeaponDropDef {
  id: string;
  name: string;
  icon: string;
  rarity: WeaponRarity;
  weight: number;
  dmgPct: number;
  hpBonus: number;
  spdPct: number;
  woodBonus?: number;
  stoneBonus?: number;
  salvageEmbers: number;
  sources: readonly DropSource[];
}

export interface NormalDropDef {
  id: string;
  name: string;
  icon: string;
  wood?: number;
  stone?: number;
  food?: number;
  embers?: number;
  sources: readonly DropSource[];
}

export type FarmDropResult =
  | { kind: 'weapon'; item: WeaponDropDef }
  | { kind: 'normal'; item: NormalDropDef };

export const WEAPON_RARITY_COLOR: Record<WeaponRarity, string> = {
  Special: '#5b9bd5',
  Rare:    '#b48ce0',
  Relic:   '#e3b959',
};

export const WEAPON_DROPS: readonly WeaponDropDef[] = [
  // Special drops (common rare finds while farming/chopping/mining)
  {
    id: 'long_sword',
    name: 'Long Sword',
    icon: '🗡️',
    rarity: 'Special',
    weight: 30,
    dmgPct: 22, hpBonus: 0, spdPct: 0,
    salvageEmbers: 18,
    sources: ['tree', 'rock'],
  },
  {
    id: 'dual_sword',
    name: 'Dual Sword',
    icon: '⚔️',
    rarity: 'Special',
    weight: 26,
    dmgPct: 30, hpBonus: 0, spdPct: 4,
    salvageEmbers: 22,
    sources: ['rock', 'tree', 'bush'],
  },
  {
    id: 'cleaver_axe',
    name: 'Cleaver Axe',
    icon: '🪓',
    rarity: 'Special',
    weight: 26,
    dmgPct: 20, hpBonus: 0, spdPct: 0, woodBonus: 1,
    salvageEmbers: 20,
    sources: ['tree'],
  },
  {
    id: 'pickaxe_blade',
    name: 'Pickaxe Blade',
    icon: '⛏️',
    rarity: 'Special',
    weight: 26,
    dmgPct: 18, hpBonus: 0, spdPct: 0, stoneBonus: 1,
    salvageEmbers: 20,
    sources: ['rock'],
  },

  // Rare drops
  {
    id: 'forest_katana',
    name: 'Forest Katana',
    icon: '🗡️',
    rarity: 'Rare',
    weight: 12,
    dmgPct: 42, hpBonus: 0, spdPct: 6,
    salvageEmbers: 45,
    sources: ['tree', 'fish'],
  },
  {
    id: 'twin_fang_blades',
    name: 'Twin Fang Blades',
    icon: '⚔️',
    rarity: 'Rare',
    weight: 11,
    dmgPct: 48, hpBonus: 0, spdPct: 8,
    salvageEmbers: 48,
    sources: ['bush', 'rock', 'fish'],
  },
  {
    id: 'rune_broadsword',
    name: 'Rune Broadsword',
    icon: '🛡️',
    rarity: 'Rare',
    weight: 10,
    dmgPct: 55, hpBonus: 30, spdPct: 0,
    salvageEmbers: 52,
    sources: ['rock'],
  },

  // Relic drops (jackpot!)
  {
    id: 'elderheart_greatsword',
    name: 'Elderheart Greatsword',
    icon: '⚜️',
    rarity: 'Relic',
    weight: 4,
    dmgPct: 75, hpBonus: 50, spdPct: 0, woodBonus: 1,
    salvageEmbers: 110,
    sources: ['tree'],
  },
  {
    id: 'shadow_dual_sabers',
    name: 'Shadow Dual Sabers',
    icon: '✦',
    rarity: 'Relic',
    weight: 4,
    dmgPct: 80, hpBonus: 0, spdPct: 14,
    salvageEmbers: 115,
    sources: ['bush', 'fish'],
  },
  {
    id: 'wildbound_mythic_blade',
    name: 'Wildbound Mythic Blade',
    icon: '👑',
    rarity: 'Relic',
    weight: 2,
    dmgPct: 110, hpBonus: 70, spdPct: 12,
    salvageEmbers: 180,
    sources: ['tree', 'rock', 'bush', 'fish'],
  },
];

export const NORMAL_DROPS: readonly NormalDropDef[] = [
  { id: 'hardwood_branch', name: 'Hardwood Branch', icon: '🪵', wood: 2,   sources: ['tree'] },
  { id: 'flint_shard',     name: 'Flint Shard',     icon: '🪨', stone: 2,  sources: ['rock'] },
  { id: 'wild_herbs',      name: 'Wild Herbs',      icon: '🌿', food: 1,   sources: ['bush', 'tree'] },
  { id: 'ember_pebble',    name: 'Ember Pebble',    icon: '✦',  embers: 4, sources: ['rock', 'fish'] },
  { id: 'river_pearl',     name: 'River Pearl',     icon: '💧', embers: 6, sources: ['fish'] },
];

export const MAX_DROPPED_WEAPONS = 12;

export function findWeaponDrop(id: string | null | undefined): WeaponDropDef | null {
  if (!id) return null;
  return WEAPON_DROPS.find((w) => w.id === id) ?? null;
}

export function getWeaponPower(w: WeaponDropDef | null): number {
  if (!w) return 0;
  return w.dmgPct + w.spdPct * 1.5 + w.hpBonus * 0.4 + (w.woodBonus ?? 0) * 6 + (w.stoneBonus ?? 0) * 6;
}

export function formatWeaponStats(w: WeaponDropDef): string {
  const parts: string[] = [];
  if (w.dmgPct) parts.push(`+${w.dmgPct}% dmg`);
  if (w.hpBonus) parts.push(`+${w.hpBonus} HP`);
  if (w.spdPct) parts.push(`+${w.spdPct}% speed`);
  if (w.woodBonus) parts.push(`+${w.woodBonus} wood/tree`);
  if (w.stoneBonus) parts.push(`+${w.stoneBonus} stone/rock`);
  return parts.join(' · ');
}

export function formatNormalDropGain(d: NormalDropDef): string {
  if (d.wood) return `+${d.wood} Wood`;
  if (d.stone) return `+${d.stone} Stone`;
  if (d.food) return `+${d.food} Food`;
  if (d.embers) return `+${d.embers} Embers`;
  return '';
}

export function rollFarmDrop(
  source: DropSource,
  biomeXpMult = 1,
  rng: () => number = Math.random,
): FarmDropResult | null {
  const biomeBonus = Math.max(0, (biomeXpMult - 1) * 0.04); // deeper biomes drop slightly more rares
  const baseWeaponChance = source === 'rock' ? 0.08 : source === 'tree' ? 0.07 : source === 'fish' ? 0.05 : 0.04;
  const weaponChance = Math.min(0.2, baseWeaponChance + biomeBonus);
  const normalChance = source === 'tree' || source === 'rock' ? 0.26 : 0.22;

  const roll = rng();
  if (roll < weaponChance) {
    const pool = WEAPON_DROPS.filter((w) => w.sources.includes(source));
    const totalW = pool.reduce((s, w) => s + w.weight, 0);
    let pick = rng() * totalW;
    for (const w of pool) {
      pick -= w.weight;
      if (pick <= 0) return { kind: 'weapon', item: w };
    }
    return { kind: 'weapon', item: pool[0] };
  }

  if (roll < weaponChance + normalChance) {
    const pool = NORMAL_DROPS.filter((d) => d.sources.includes(source));
    if (pool.length > 0) {
      return { kind: 'normal', item: pool[Math.floor(rng() * pool.length)] };
    }
  }

  return null;
}
