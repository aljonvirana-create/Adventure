// Deterministic endless world chunk generator, biome rules, river math, and save-delta helpers.

export const CHUNK_SIZE = 40;
export const RIVER_X = -18;
export const RIVER_HALF_W = 4.6;
export const CAMPFIRE_POS = { x: 0, z: 0 } as const;
export const CABIN_POS = { x: 8.5, z: -6.5 } as const;
export const SAFE_ZONE_R = 7;

export type BiomeId = 'safe_forest' | 'deep_woods' | 'rocky_highlands' | 'elder_grove' | 'ancient_ruins';

export interface BiomeDef {
  id: BiomeId;
  label: string;
  groundColor: number;
  mapColor: string;
  treeMin: number;
  treeMax: number;
  rockMin: number;
  rockMax: number;
  bushMin: number;
  bushMax: number;
  stoneBonus: number;
  woodBonus: number;
  xpMult: number;
  monsterHpMult: number;
  monsterDmgBonus: number;
  monsterCapBonus: number;
  dropChance: number;
}

export const BIOMES: Record<BiomeId, BiomeDef> = {
  safe_forest: {
    id: 'safe_forest',
    label: 'Safe Forest',
    groundColor: 0x2f6138,
    mapColor: '#132019',
    treeMin: 11, treeMax: 15,
    rockMin: 3,  rockMax: 5,
    bushMin: 2,  bushMax: 4,
    stoneBonus: 0, woodBonus: 0,
    xpMult: 1.0,
    monsterHpMult: 1.0, monsterDmgBonus: 0, monsterCapBonus: 0,
    dropChance: 0.7,
  },
  deep_woods: {
    id: 'deep_woods',
    label: 'Deep Woods',
    groundColor: 0x234c30,
    mapColor: '#0f1d16',
    treeMin: 14, treeMax: 18,
    rockMin: 4,  rockMax: 6,
    bushMin: 2,  bushMax: 3,
    stoneBonus: 0, woodBonus: 1,
    xpMult: 1.35,
    monsterHpMult: 1.3, monsterDmgBonus: 2, monsterCapBonus: 1,
    dropChance: 0.78,
  },
  rocky_highlands: {
    id: 'rocky_highlands',
    label: 'Rocky Highlands',
    groundColor: 0x3b493f,
    mapColor: '#19221e',
    treeMin: 6,  treeMax: 10,
    rockMin: 8,  rockMax: 12,
    bushMin: 1,  bushMax: 2,
    stoneBonus: 1, woodBonus: 0,
    xpMult: 1.4,
    monsterHpMult: 1.35, monsterDmgBonus: 2, monsterCapBonus: 1,
    dropChance: 0.8,
  },
  elder_grove: {
    id: 'elder_grove',
    label: 'Elder Grove',
    groundColor: 0x1e4038,
    mapColor: '#0d1b1a',
    treeMin: 10, treeMax: 14,
    rockMin: 4,  rockMax: 7,
    bushMin: 2,  bushMax: 4,
    stoneBonus: 1, woodBonus: 2,
    xpMult: 1.9,
    monsterHpMult: 1.75, monsterDmgBonus: 4, monsterCapBonus: 2,
    dropChance: 0.9,
  },
  ancient_ruins: {
    id: 'ancient_ruins',
    label: 'Ancient Ruins',
    groundColor: 0x2f383a,
    mapColor: '#151b1e',
    treeMin: 4,  treeMax: 8,
    rockMin: 7,  rockMax: 11,
    bushMin: 1,  bushMax: 2,
    stoneBonus: 2, woodBonus: 1,
    xpMult: 2.0,
    monsterHpMult: 1.85, monsterDmgBonus: 4, monsterCapBonus: 2,
    dropChance: 0.92,
  },
};

export interface ChunkCoords {
  cx: number;
  cz: number;
}

export interface ChunkTreeSpec {
  id: number;
  x: number;
  z: number;
  scale: number;
  elder?: boolean;
}

export interface ChunkRockSpec {
  id: number;
  x: number;
  z: number;
  scale: number;
  rotY: number;
}

export interface ChunkBushSpec {
  id: number;
  x: number;
  z: number;
}

export interface ChunkFishSpec {
  id: number;
  x: number;
  z: number;
  dir: number;
  speed: number;
  phase: number;
}

export interface ChunkLandmarkSpec {
  type: 'ruin_ring' | 'elder_monolith';
  x: number;
  z: number;
  radius: number;
}

export interface ChunkData {
  cx: number;
  cz: number;
  key: string;
  biome: BiomeDef;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  trees: ChunkTreeSpec[];
  rocks: ChunkRockSpec[];
  bushes: ChunkBushSpec[];
  fishes: ChunkFishSpec[];
  landmarks: ChunkLandmarkSpec[];
}

export interface ChunkDelta {
  /** Chopped trees: local id -> remaining respawn timer (seconds) */
  t?: Record<string, number>;
  /** Mined rocks: local id -> remaining respawn timer (seconds) */
  r?: Record<string, number>;
  /** Harvested bushes: local id -> remaining respawn timer (seconds) */
  b?: Record<string, number>;
}

export type WorldDeltas = Record<string, ChunkDelta>;

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function worldToChunk(x: number, z: number): ChunkCoords {
  return {
    cx: Math.floor((x + CHUNK_SIZE / 2) / CHUNK_SIZE),
    cz: Math.floor((z + CHUNK_SIZE / 2) / CHUNK_SIZE),
  };
}

export function chunkCenter(cx: number, cz: number): { x: number; z: number } {
  return { x: cx * CHUNK_SIZE, z: cz * CHUNK_SIZE };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Continuous deterministic river centerline. Exact at x = -18 near camp (|z| <= 22). */
export function riverCenterX(z: number): number {
  const az = Math.abs(z);
  if (az <= 22) return RIVER_X;
  const blend = smoothstep(22, 62, az);
  const meander = Math.sin(z * 0.017) * 14 + Math.sin(z * 0.0068 + 0.7) * 9;
  return RIVER_X + meander * blend;
}

export function isRiverAt(x: number, z: number): boolean {
  return Math.abs(x - riverCenterX(z)) < RIVER_HALF_W;
}

/**
 * Deterministic terrain elevation hook.
 * - Strictly flat (0) inside the starting camp clearing (radius 28u around 0,0),
 *   around the cabin, and along the river channel so camp builds & swimming stay exact.
 * - Gentle rolling stylized hills emerge smoothly further into the deep wilderness.
 */
export function getGroundY(x: number, z: number): number {
  const campDist = Math.hypot(x, z);
  if (campDist <= 28) return 0;
  const riverDist = Math.abs(x - riverCenterX(z));
  if (riverDist <= RIVER_HALF_W + 6) return 0;
  const campBlend = smoothstep(28, 62, campDist);
  const riverBlend = smoothstep(RIVER_HALF_W + 6, RIVER_HALF_W + 20, riverDist);
  const rawHill =
    Math.sin(x * 0.042) * Math.cos(z * 0.038) * 1.15 +
    Math.sin((x + z) * 0.021) * 0.75 +
    Math.cos(z * 0.065 - x * 0.03) * 0.28;
  return Math.max(-0.22, Math.min(2.2, rawHill)) * campBlend * riverBlend;
}

export function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashChunk(cx: number, cz: number, salt = 0): number {
  let h = Math.imul(cx | 0, 374761393) ^ Math.imul(cz | 0, 668265263) ^ Math.imul(salt | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export function getBiomeForCoords(x: number, z: number): BiomeDef {
  const dist = Math.hypot(x, z);
  if (dist < 70) return BIOMES.safe_forest;
  const c = worldToChunk(x, z);
  const pick = (hashChunk(c.cx, c.cz, 911) % 1000) / 1000;
  if (dist < 165) {
    return pick > 0.54 ? BIOMES.rocky_highlands : BIOMES.deep_woods;
  }
  return pick > 0.5 ? BIOMES.ancient_ruins : BIOMES.elder_grove;
}

export function getBiomeForChunk(cx: number, cz: number): BiomeDef {
  if (cx === 0 && cz === 0) return BIOMES.safe_forest;
  const center = chunkCenter(cx, cz);
  return getBiomeForCoords(center.x, center.z);
}

export function chunkHasRiver(cx: number, cz: number): boolean {
  const minX = cx * CHUNK_SIZE - CHUNK_SIZE / 2;
  const maxX = minX + CHUNK_SIZE;
  const minZ = cz * CHUNK_SIZE - CHUNK_SIZE / 2;
  const maxZ = minZ + CHUNK_SIZE;
  const margin = RIVER_HALF_W + 2.5;
  for (let i = 0; i <= 4; i++) {
    const z = minZ + ((maxZ - minZ) * i) / 4;
    const rx = riverCenterX(z);
    if (rx + margin >= minX && rx - margin <= maxX) return true;
  }
  return false;
}

export function generateChunkData(cx: number, cz: number): ChunkData {
  const key = chunkKey(cx, cz);
  const minX = cx * CHUNK_SIZE - CHUNK_SIZE / 2;
  const maxX = minX + CHUNK_SIZE;
  const minZ = cz * CHUNK_SIZE - CHUNK_SIZE / 2;
  const maxZ = minZ + CHUNK_SIZE;
  const biome = getBiomeForChunk(cx, cz);
  const rng = makeSeededRng(hashChunk(cx, cz, 4242));

  const trees: ChunkTreeSpec[] = [];
  const rocks: ChunkRockSpec[] = [];
  const bushes: ChunkBushSpec[] = [];
  const fishes: ChunkFishSpec[] = [];
  const landmarks: ChunkLandmarkSpec[] = [];

  const isStartChunk = cx === 0 && cz === 0;
  const center = chunkCenter(cx, cz);

  // Far-wilderness landmarks (deterministic per chunk)
  if (!isStartChunk && (biome.id === 'ancient_ruins' || biome.id === 'elder_grove')) {
    if (rng() < 0.42) {
      const lx = center.x + (rng() - 0.5) * 14;
      const lz = center.z + (rng() - 0.5) * 14;
      if (Math.abs(lx - riverCenterX(lz)) > RIVER_HALF_W + 6.5) {
        landmarks.push({
          type: biome.id === 'ancient_ruins' ? 'ruin_ring' : 'elder_monolith',
          x: lx,
          z: lz,
          radius: biome.id === 'ancient_ruins' ? 4.4 : 2.6,
        });
      }
    }
  }

  const clearOfStart = (x: number, z: number, campPad: number, cabinPad: number) => {
    if (!isStartChunk) return true;
    if (Math.hypot(x - CAMPFIRE_POS.x, z - CAMPFIRE_POS.z) < campPad) return false;
    if (Math.hypot(x - CABIN_POS.x, z - CABIN_POS.z) < cabinPad) return false;
    return true;
  };

  const clearOfLandmarks = (x: number, z: number, pad: number) =>
    landmarks.every((lm) => Math.hypot(x - lm.x, z - lm.z) >= lm.radius + pad);

  const treeCount = biome.treeMin + Math.floor(rng() * (biome.treeMax - biome.treeMin + 1));
  for (let i = 0; i < treeCount; i++) {
    for (let tries = 0; tries < 22; tries++) {
      const x = minX + 1.8 + rng() * (CHUNK_SIZE - 3.6);
      const z = minZ + 1.8 + rng() * (CHUNK_SIZE - 3.6);
      if (!clearOfStart(x, z, 7.6, 6.2)) continue;
      if (!clearOfLandmarks(x, z, 2.2)) continue;
      if (Math.abs(x - riverCenterX(z)) < RIVER_HALF_W + 2.8) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3.5)) continue;
      const elder = biome.id === 'elder_grove' && rng() < 0.25;
      const scale = elder ? 1.4 + rng() * 0.35 : 0.85 + rng() * 0.52;
      trees.push({ id: trees.length, x, z, scale, elder });
      break;
    }
  }

  const rockCount = biome.rockMin + Math.floor(rng() * (biome.rockMax - biome.rockMin + 1));
  for (let i = 0; i < rockCount; i++) {
    for (let tries = 0; tries < 20; tries++) {
      const x = minX + 1.8 + rng() * (CHUNK_SIZE - 3.6);
      const z = minZ + 1.8 + rng() * (CHUNK_SIZE - 3.6);
      if (!clearOfStart(x, z, 6.5, 5.5)) continue;
      if (!clearOfLandmarks(x, z, 2.0)) continue;
      if (Math.abs(x - riverCenterX(z)) < RIVER_HALF_W + 2.2) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.5)) continue;
      if (rocks.some((r) => Math.hypot(r.x - x, r.z - z) < 2.4)) continue;
      rocks.push({ id: rocks.length, x, z, scale: 0.78 + rng() * 0.52, rotY: rng() * Math.PI * 2 });
      break;
    }
  }

  const bushCount = biome.bushMin + Math.floor(rng() * (biome.bushMax - biome.bushMin + 1));
  for (let i = 0; i < bushCount; i++) {
    for (let tries = 0; tries < 18; tries++) {
      const x = minX + 2 + rng() * (CHUNK_SIZE - 4);
      const z = minZ + 2 + rng() * (CHUNK_SIZE - 4);
      if (!clearOfStart(x, z, 6.0, 5.0)) continue;
      if (!clearOfLandmarks(x, z, 1.8)) continue;
      if (Math.abs(x - riverCenterX(z)) < RIVER_HALF_W + 2.2) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.0)) continue;
      if (rocks.some((r) => Math.hypot(r.x - x, r.z - z) < 2.0)) continue;
      bushes.push({ id: bushes.length, x, z });
      break;
    }
  }

  // Deterministic river fish whenever the river intersects this chunk
  const fishTarget = isStartChunk ? 5 : 2;
  for (let i = 0; i < fishTarget; i++) {
    const z = minZ + 4 + ((CHUNK_SIZE - 8) * (i + 0.5)) / fishTarget + (rng() - 0.5) * 3;
    const rx = riverCenterX(z);
    if (rx >= minX - 1 && rx <= maxX + 1) {
      fishes.push({
        id: fishes.length,
        x: rx + (rng() - 0.5) * 4.2,
        z,
        dir: rng() > 0.5 ? 1 : -1,
        speed: 1.6 + rng() * 1.4,
        phase: rng() * Math.PI * 2,
      });
    }
  }

  return { cx, cz, key, biome, minX, maxX, minZ, maxZ, trees, rocks, bushes, fishes, landmarks };
}

export function normalizeWorldDeltas(raw: unknown): WorldDeltas {
  if (!raw || typeof raw !== 'object') return {};
  const out: WorldDeltas = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const v = val as ChunkDelta;
    const entry: ChunkDelta = {};
    for (const kind of ['t', 'r', 'b'] as const) {
      const bucket = v[kind];
      if (!bucket || typeof bucket !== 'object') continue;
      const clean: Record<string, number> = {};
      for (const [id, timer] of Object.entries(bucket)) {
        const n = Number(timer);
        if (Number.isFinite(n) && n > 0) clean[id] = n;
      }
      if (Object.keys(clean).length > 0) entry[kind] = clean;
    }
    if (entry.t || entry.r || entry.b) out[key] = entry;
  }
  return out;
}

export function setDeltaEntry(
  deltas: WorldDeltas,
  key: string,
  kind: 't' | 'r' | 'b',
  localId: number,
  timer: number,
): void {
  const idStr = String(localId);
  if (timer > 0) {
    if (!deltas[key]) deltas[key] = {};
    if (!deltas[key][kind]) deltas[key][kind] = {};
    deltas[key][kind]![idStr] = Math.round(timer * 10) / 10;
  } else if (deltas[key] && deltas[key][kind]) {
    delete deltas[key][kind]![idStr];
    if (Object.keys(deltas[key][kind]!).length === 0) delete deltas[key][kind];
    if (!deltas[key].t && !deltas[key].r && !deltas[key].b) delete deltas[key];
  }
}

export function getDeltaTimer(
  deltas: WorldDeltas,
  key: string,
  kind: 't' | 'r' | 'b',
  localId: number,
): number {
  const v = deltas[key]?.[kind]?.[String(localId)];
  return typeof v === 'number' && v > 0 ? v : 0;
}
