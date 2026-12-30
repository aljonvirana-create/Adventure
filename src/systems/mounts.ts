import type { ResourceCost } from './market';

export type MountId = 'bike' | 'horse' | 'wolf' | 'dragon';

export interface MountDef {
  id: MountId;
  icon: string;
  name: string;
  desc: string;
  reqLevel: number;
  cost: ResourceCost;
  emberCost: number;
  /** Fractional bonus added to moveSpeedMult() while mounted (e.g. 0.55 = +55%). */
  speedBonus: number;
  /** Passive Max HP bonus while actively mounted. */
  hpBonus: number;
  /** Fractional damage bonus while actively mounted (e.g. 0.10 = +10%). */
  dmgBonus: number;
  /** Whether the mount glides over river water without dismounting. */
  canFlyOverWater: boolean;
  /** Seat height (Y) for the hero rig root when riding. */
  seatY: number;
  /** Base hover height above ground for flying mounts. */
  hoverY: number;
}

export interface MountPlayerResources {
  level: number;
  wood: number;
  stone: number;
  fangs: number;
  silk: number;
  embers: number;
}

export interface MountState {
  ownedMounts: MountId[];
  activeMount: MountId | null;
  mounted: boolean;
}

export const MOUNT_DEFS: readonly MountDef[] = [
  {
    id: 'bike',
    icon: '🏍️',
    name: 'Trail Bike',
    desc: '+55% travel speed · crafted starter mount',
    reqLevel: 5,
    cost: { wood: 10, stone: 8 },
    emberCost: 0,
    speedBonus: 0.55,
    hpBonus: 0,
    dmgBonus: 0,
    canFlyOverWater: false,
    seatY: 0.0,
    hoverY: 0,
  },
  {
    id: 'horse',
    icon: '🐎',
    name: 'Forest Horse',
    desc: '+80% travel speed · smooth cross-country stride',
    reqLevel: 12,
    cost: { wood: 18, stone: 10 },
    emberCost: 20,
    speedBonus: 0.80,
    hpBonus: 0,
    dmgBonus: 0,
    canFlyOverWater: false,
    seatY: 0.54,
    hoverY: 0,
  },
  {
    id: 'wolf',
    icon: '🐺',
    name: 'Giant Dire Dog',
    desc: '+105% speed · +30 Max HP & +10% dmg while riding',
    reqLevel: 22,
    cost: { fangs: 4 },
    emberCost: 45,
    speedBonus: 1.05,
    hpBonus: 30,
    dmgBonus: 0.10,
    canFlyOverWater: false,
    seatY: 0.34,
    hoverY: 0,
  },
  {
    id: 'dragon',
    icon: '🐉',
    name: 'Elder Dragon',
    desc: '+140% speed · glides low and flies over rivers',
    reqLevel: 40,
    cost: { silk: 5, fangs: 6 },
    emberCost: 95,
    speedBonus: 1.40,
    hpBonus: 0,
    dmgBonus: 0,
    canFlyOverWater: true,
    seatY: 0.36,
    hoverY: 0.72,
  },
];

const VALID_MOUNT_IDS = new Set<string>(MOUNT_DEFS.map((m) => m.id));

export function isMountId(val: unknown): val is MountId {
  return typeof val === 'string' && VALID_MOUNT_IDS.has(val);
}

export function findMountDef(id: string | null | undefined): MountDef | null {
  if (!id) return null;
  return MOUNT_DEFS.find((m) => m.id === id) ?? null;
}

export function canAffordMount(player: MountPlayerResources, mount: MountDef): boolean {
  if (player.embers < mount.emberCost) return false;
  for (const [k, v] of Object.entries(mount.cost) as [keyof ResourceCost, number | undefined][]) {
    if (typeof v === 'number' && player[k] < v) return false;
  }
  return true;
}

export function formatMountCost(mount: MountDef): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(mount.cost)) {
    if (typeof v === 'number' && v > 0) parts.push(`${v} ${k}`);
  }
  if (mount.emberCost > 0) parts.push(`${mount.emberCost} embers`);
  return parts.join(' + ');
}

export function getMountSpeedBonus(activeMount: string | null | undefined, mounted: boolean): number {
  if (!mounted) return 0;
  return findMountDef(activeMount)?.speedBonus ?? 0;
}

export function getMountHpBonus(activeMount: string | null | undefined, mounted: boolean): number {
  if (!mounted) return 0;
  return findMountDef(activeMount)?.hpBonus ?? 0;
}

export function getMountDmgBonus(activeMount: string | null | undefined, mounted: boolean): number {
  if (!mounted) return 0;
  return findMountDef(activeMount)?.dmgBonus ?? 0;
}

export function normalizeMountState(
  rawOwned: unknown,
  rawActive: unknown,
  rawMounted: unknown,
): MountState {
  const owned: MountId[] = [];
  if (Array.isArray(rawOwned)) {
    for (const item of rawOwned) {
      if (isMountId(item) && !owned.includes(item)) owned.push(item);
    }
  }
  const active: MountId | null = isMountId(rawActive) && owned.includes(rawActive)
    ? rawActive
    : (owned.length > 0 ? owned[0] : null);
  const mounted = Boolean(rawMounted && active);
  return { ownedMounts: owned, activeMount: active, mounted };
}
