import type { ResourceCost, ResourceKey } from './market';

/** Modular snap-to-grid unit size (2u × 2u tiles). */
export const BUILD_GRID_SIZE = 2;
export const MAX_BUILD_PIECES_TOTAL = 800;
export const MAX_BUILD_COORD = 2000;

export type BuildableId =
  | 'floor'
  | 'wall_wood'
  | 'wall_stone'
  | 'roof'
  | 'fence'
  | 'door'
  | 'torch'
  | 'worktable'
  | 'chest';

export type BuildRotation = 0 | 1 | 2 | 3;

export interface BuildableDef {
  id: BuildableId;
  name: string;
  shortName: string;
  reqLevel: number;
  cost: ResourceCost;
  maxHp: number;
  blocksMovement: boolean;
  emitsLight: boolean;
  refundOnRemove: ResourceCost;
  /** Local collision half-extents before quarter-turn rotation. */
  halfX: number;
  halfZ: number;
  /** Approximate visual height (used for ghost preview & stacking). */
  height: number;
  toggleable?: boolean;
  walkableTop?: boolean;
}

export interface BuildPlacement {
  id: BuildableId;
  gx: number;
  gz: number;
  rot: BuildRotation;
  layer?: number;
  open?: boolean;
}

/** Compact per-chunk delta map: chunkKey("cx,cz") -> list of placed pieces. */
export type BuildDeltas = Record<string, BuildPlacement[]>;

export const BUILDABLES: readonly BuildableDef[] = [
  {
    id: 'floor',
    name: 'Wood Floor',
    shortName: 'Floor',
    reqLevel: 1,
    cost: { wood: 2 },
    maxHp: 60,
    blocksMovement: false,
    emitsLight: false,
    refundOnRemove: { wood: 1 },
    halfX: 1.0,
    halfZ: 1.0,
    height: 0.14,
    walkableTop: true,
  },
  {
    id: 'wall_wood',
    name: 'Wood Wall',
    shortName: 'Wood Wall',
    reqLevel: 1,
    cost: { wood: 3 },
    maxHp: 90,
    blocksMovement: true,
    emitsLight: false,
    refundOnRemove: { wood: 2 },
    halfX: 1.0,
    halfZ: 0.18,
    height: 2.2,
  },
  {
    id: 'wall_stone',
    name: 'Stone Wall',
    shortName: 'Stone',
    reqLevel: 3,
    cost: { stone: 3 },
    maxHp: 180,
    blocksMovement: true,
    emitsLight: false,
    refundOnRemove: { stone: 2 },
    halfX: 1.0,
    halfZ: 0.24,
    height: 2.3,
  },
  {
    id: 'roof',
    name: 'Roof / Ramp',
    shortName: 'Roof',
    reqLevel: 2,
    cost: { wood: 2, stone: 1 },
    maxHp: 80,
    blocksMovement: false,
    emitsLight: false,
    refundOnRemove: { wood: 1 },
    halfX: 1.05,
    halfZ: 1.05,
    height: 0.85,
    walkableTop: true,
  },
  {
    id: 'fence',
    name: 'Fence',
    shortName: 'Fence',
    reqLevel: 1,
    cost: { wood: 1 },
    maxHp: 50,
    blocksMovement: true,
    emitsLight: false,
    refundOnRemove: { wood: 1 },
    halfX: 1.0,
    halfZ: 0.12,
    height: 0.95,
  },
  {
    id: 'door',
    name: 'Door',
    shortName: 'Door',
    reqLevel: 2,
    cost: { wood: 3 },
    maxHp: 80,
    blocksMovement: true,
    emitsLight: false,
    refundOnRemove: { wood: 2 },
    halfX: 1.0,
    halfZ: 0.18,
    height: 2.1,
    toggleable: true,
  },
  {
    id: 'torch',
    name: 'Camp Torch',
    shortName: 'Torch',
    reqLevel: 1,
    cost: { wood: 1, stone: 1 },
    maxHp: 40,
    blocksMovement: false,
    emitsLight: true,
    refundOnRemove: { wood: 1 },
    halfX: 0.22,
    halfZ: 0.22,
    height: 1.65,
  },
  {
    id: 'worktable',
    name: 'Worktable',
    shortName: 'Table',
    reqLevel: 2,
    cost: { wood: 4, stone: 2 },
    maxHp: 110,
    blocksMovement: true,
    emitsLight: false,
    refundOnRemove: { wood: 2, stone: 1 },
    halfX: 0.82,
    halfZ: 0.48,
    height: 0.96,
  },
  {
    id: 'chest',
    name: 'Storage Chest',
    shortName: 'Chest',
    reqLevel: 2,
    cost: { wood: 4, stone: 1 },
    maxHp: 100,
    blocksMovement: true,
    emitsLight: false,
    refundOnRemove: { wood: 2 },
    halfX: 0.56,
    halfZ: 0.36,
    height: 0.72,
  },
];

const VALID_BUILDABLE_IDS = new Set<string>(BUILDABLES.map((b) => b.id));

export function isBuildableId(value: unknown): value is BuildableId {
  return typeof value === 'string' && VALID_BUILDABLE_IDS.has(value);
}

export function findBuildable(id: string | null | undefined): BuildableDef | null {
  if (!id) return null;
  return BUILDABLES.find((b) => b.id === id) ?? null;
}

export function canAffordBuildable(
  resources: Partial<Record<ResourceKey, number>>,
  def: BuildableDef,
): boolean {
  for (const [k, v] of Object.entries(def.cost) as [ResourceKey, number | undefined][]) {
    if (typeof v === 'number' && (resources[k] ?? 0) < v) return false;
  }
  return true;
}

export function formatBuildableCost(def: BuildableDef): string {
  return (Object.entries(def.cost) as [ResourceKey, number | undefined][])
    .filter(([, v]) => typeof v === 'number' && v > 0)
    .map(([k, v]) => `${v} ${k === 'wood' ? 'W' : k === 'stone' ? 'S' : k}`)
    .join(' · ');
}

export function normalizeBuildRotation(rot: unknown): BuildRotation {
  const n = Math.round(Number(rot) || 0) % 4;
  return ((n + 4) % 4) as BuildRotation;
}

/** Snaps world coordinates onto the nearest 2u×2u grid cell center. */
export function snapToBuildGrid(x: number, z: number): { gx: number; gz: number; wx: number; wz: number } {
  const gx = Math.round(x / BUILD_GRID_SIZE);
  const gz = Math.round(z / BUILD_GRID_SIZE);
  return { gx, gz, wx: gx * BUILD_GRID_SIZE, wz: gz * BUILD_GRID_SIZE };
}

export function gridToWorld(gx: number, gz: number): { x: number; z: number } {
  return { x: gx * BUILD_GRID_SIZE, z: gz * BUILD_GRID_SIZE };
}

export function buildCellKey(gx: number, gz: number, layer = 0): string {
  return `${gx},${gz},${layer}`;
}

/** Backward-compatible normalization for saved buildDeltas (returns {} for older saves). */
export function normalizeBuildDeltas(raw: unknown): BuildDeltas {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: BuildDeltas = {};
  let total = 0;
  for (const [ck, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^-?\d+,-?\d+$/.test(ck) || !Array.isArray(list)) continue;
    const seen = new Set<string>();
    const clean: BuildPlacement[] = [];
    for (const item of list) {
      if (total >= MAX_BUILD_PIECES_TOTAL) break;
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (!isBuildableId(rec.id)) continue;
      const gx = Math.round(Number(rec.gx));
      const gz = Math.round(Number(rec.gz));
      if (!Number.isFinite(gx) || !Number.isFinite(gz)) continue;
      if (Math.abs(gx) > MAX_BUILD_COORD || Math.abs(gz) > MAX_BUILD_COORD) continue;
      const layer = Math.max(0, Math.min(2, Math.round(Number(rec.layer) || 0)));
      const cell = buildCellKey(gx, gz, layer);
      if (seen.has(cell)) continue;
      seen.add(cell);
      const entry: BuildPlacement = {
        id: rec.id,
        gx,
        gz,
        rot: normalizeBuildRotation(rec.rot),
      };
      if (layer > 0) entry.layer = layer;
      if (rec.id === 'door' && rec.open) entry.open = true;
      clean.push(entry);
      total++;
    }
    if (clean.length > 0) out[ck] = clean;
  }
  return out;
}

export function flattenBuildDeltas(deltas: BuildDeltas): BuildPlacement[] {
  const out: BuildPlacement[] = [];
  for (const list of Object.values(deltas)) {
    for (const p of list) out.push(p);
  }
  return out;
}

export function getRotatedHalfExtents(def: BuildableDef, rot: BuildRotation): { hx: number; hz: number } {
  return rot % 2 === 1 ? { hx: def.halfZ, hz: def.halfX } : { hx: def.halfX, hz: def.halfZ };
}
