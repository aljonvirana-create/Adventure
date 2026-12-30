export type ResourceKey = 'wood' | 'stone' | 'fangs' | 'silk';
export type ResourceCost = Partial<Record<ResourceKey, number>>;

export type MarketItemId =
  | 'flare'
  | 'sword1'
  | 'charm1'
  | 'boots'
  | 'sword2'
  | 'charm2'
  | 'sword3';

export type RarityName = 'Common' | 'Rare' | 'Epic' | 'Mythic';

export interface RarityDef {
  name: RarityName;
  weight: number;
  hp: number;
  dmg: number;
  spd: number;
  salvage: number;
}

export interface MysticGearItem {
  name: string;
  rarity: RarityName;
  hp: number;
  dmg: number;
  spd: number;
}

export interface DailyDeal {
  id: MarketItemId;
  pct: 30 | 40 | 50;
}

export interface DailyClaimedState {
  day: number;
  ids: string[];
}

export interface ConvertRow {
  id: string;
  name: string;
  cost: ResourceCost;
  gain: number;
}

export interface MarketItemDef {
  id: MarketItemId;
  icon: string;
  name: string;
  desc: string;
  reqLevel: number;
  cost: ResourceCost;
}

export interface MarketPlayerState {
  level: number;
  wood: number;
  stone: number;
  fangs: number;
  silk: number;
  embers: number;
  flares: number;
  swordTier: number;
  gearVitality: boolean;
  gearWard: boolean;
  swiftBoots: boolean;
  hp: number;
  maxHp: number;
  mysticGear?: MysticGearItem[];
  dailyClaimed: DailyClaimedState;
}

export const MYSTIC_GEAR_CAP = 6;
export const MYSTERY_CHEST_EMBER_COST = 35;
export const MYSTERY_CHEST_MATS: ResourceCost = { wood: 6, stone: 6, fangs: 1, silk: 1 };

export const RARITIES: readonly RarityDef[] = [
  { name: 'Common', weight: 60, hp: 10, dmg: 3, spd: 2, salvage: 10 },
  { name: 'Rare',   weight: 28, hp: 25, dmg: 7, spd: 5, salvage: 25 },
  { name: 'Epic',   weight: 10, hp: 50, dmg: 12, spd: 9, salvage: 60 },
  { name: 'Mythic', weight: 2,  hp: 100, dmg: 20, spd: 15, salvage: 150 },
];

export const RARITY_SALVAGE: Record<RarityName, number> = {
  Common: 10,
  Rare: 25,
  Epic: 60,
  Mythic: 150,
};

export const GEAR_NAMES: readonly string[] = ['Amulet', 'Signet', 'Talisman', 'Idol', 'Band', 'Relic'];

export const CONVERT_ROWS: readonly ConvertRow[] = [
  { id: 'w20',  name: '20 Wood → 12 Embers',    cost: { wood: 20 },  gain: 12 },
  { id: 's20',  name: '20 Stone → 12 Embers',   cost: { stone: 20 }, gain: 12 },
  { id: 'fang', name: '1 Boar Fang → 8 Embers', cost: { fangs: 1 },  gain: 8 },
  { id: 'silk', name: '1 Spider Silk → 8 Embers', cost: { silk: 1 }, gain: 8 },
];

export const MARKET_ITEMS: readonly MarketItemDef[] = [
  { id: 'flare',  icon: '✦',  name: 'Camp Flare',       desc: 'One-use 90s refuge; creatures avoid its ring', reqLevel: 3,  cost: { wood: 6, stone: 3 } },
  { id: 'sword1', icon: '⚔️', name: 'Iron Sword',       desc: '+40% damage',                                  reqLevel: 5,  cost: { stone: 8, wood: 4 } },
  { id: 'charm1', icon: '🧿', name: 'Vitality Charm',   desc: '+40 Max HP',                                   reqLevel: 8,  cost: { wood: 6, stone: 3 } },
  { id: 'boots',  icon: '🥾', name: 'Swift Boots',      desc: '+12% move speed',                              reqLevel: 10, cost: { wood: 8, stone: 4 } },
  { id: 'sword2', icon: '🗡️', name: 'Hunter Sword',     desc: '+80% damage',                                  reqLevel: 15, cost: { stone: 20, wood: 10 } },
  { id: 'charm2', icon: '🔶', name: 'Warding Charm',    desc: '+80 Max HP',                                   reqLevel: 20, cost: { stone: 15, wood: 8 } },
  { id: 'sword3', icon: '⚜️', name: 'Masterwork Sword', desc: '+120% damage',                                 reqLevel: 30, cost: { stone: 40, wood: 25 } },
];

const DEAL_PERCENTS: readonly (30 | 40 | 50)[] = [30, 40, 50];

export function seededRand(seed: number): number {
  let t = (seed + 0x6D2B79F5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function getDailyDeals(day: number): DailyDeal[] {
  const ids: MarketItemId[] = MARKET_ITEMS.map((i) => i.id);
  const picked: DailyDeal[] = [];
  for (let i = 0; i < 3; i++) {
    const idx = Math.floor(seededRand(day * 97 + i * 31) * ids.length);
    const [id] = ids.splice(idx, 1);
    const pct = DEAL_PERCENTS[Math.floor(seededRand(day * 53 + i * 17) * 3)];
    picked.push({ id, pct });
  }
  return picked;
}

export function getActiveDeal(
  itemId: string,
  dayNumber: number,
  dailyClaimed: DailyClaimedState,
): DailyDeal | null {
  if (dailyClaimed.day === dayNumber && (dailyClaimed.ids || []).includes(itemId)) {
    return null;
  }
  return getDailyDeals(dayNumber).find((d) => d.id === itemId) ?? null;
}

export function getDiscountedCost(
  item: Pick<MarketItemDef, 'id' | 'cost'>,
  dayNumber: number,
  dailyClaimed: DailyClaimedState,
): ResourceCost {
  const deal = getActiveDeal(item.id, dayNumber, dailyClaimed);
  if (!deal) return item.cost;
  const discounted: ResourceCost = {};
  for (const [k, v] of Object.entries(item.cost) as [ResourceKey, number | undefined][]) {
    if (typeof v === 'number') {
      discounted[k] = Math.max(1, Math.round(v * (1 - deal.pct / 100)));
    }
  }
  return discounted;
}

export function canAffordCost(
  player: Pick<MarketPlayerState, ResourceKey>,
  cost: ResourceCost,
): boolean {
  return (Object.entries(cost) as [ResourceKey, number | undefined][]).every(
    ([k, v]) => typeof v !== 'number' || player[k] >= v,
  );
}

export function isMarketItemOwned(player: MarketPlayerState, id: MarketItemId): boolean {
  switch (id) {
    case 'flare':  return false;
    case 'sword1': return player.swordTier >= 1;
    case 'charm1': return !!player.gearVitality;
    case 'boots':  return !!player.swiftBoots;
    case 'sword2': return player.swordTier >= 2;
    case 'charm2': return !!player.gearWard;
    case 'sword3': return player.swordTier >= 3;
  }
}

export function applyMarketItemPurchase(
  player: MarketPlayerState,
  id: MarketItemId,
  recomputeMaxHp: () => void,
): void {
  switch (id) {
    case 'flare':
      player.flares++;
      break;
    case 'sword1':
      player.swordTier = 1;
      break;
    case 'charm1':
      player.gearVitality = true;
      recomputeMaxHp();
      player.hp = Math.min(player.maxHp, player.hp + 40);
      break;
    case 'boots':
      player.swiftBoots = true;
      break;
    case 'sword2':
      player.swordTier = 2;
      break;
    case 'charm2':
      player.gearWard = true;
      recomputeMaxHp();
      player.hp = Math.min(player.maxHp, player.hp + 80);
      break;
    case 'sword3':
      player.swordTier = 3;
      break;
  }
}

export function rollMysticGear(rng: () => number = Math.random): MysticGearItem {
  const roll = rng() * 100;
  let acc = 0;
  let r = RARITIES[0];
  for (const cand of RARITIES) {
    acc += cand.weight;
    if (roll <= acc) {
      r = cand;
      break;
    }
  }
  const focus: 'hp' | 'dmg' | 'spd' = (['hp', 'dmg', 'spd'] as const)[Math.floor(rng() * 3)];
  const scale = 0.75 + rng() * 0.55;
  const baseName = GEAR_NAMES[Math.floor(rng() * GEAR_NAMES.length)];
  return {
    name: (r.name === 'Mythic' ? 'Ancient ' : '') + baseName,
    rarity: r.name,
    hp:  Math.round(r.hp  * scale * (focus === 'hp'  ? 1.5 : 0.5)),
    dmg: Math.round(r.dmg * scale * (focus === 'dmg' ? 1.5 : 0.5)),
    spd: Math.round(r.spd * scale * (focus === 'spd' ? 1.5 : 0.5)),
  };
}

export { MOUNT_DEFS, canAffordMount, findMountDef, formatMountCost } from './mounts';
export type { MountDef, MountId } from './mounts';

export function getSalvageValue(rarity: string): number {
  return RARITY_SALVAGE[rarity as RarityName] ?? 10;
}
