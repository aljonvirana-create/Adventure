/**
 * Strictly typed save schema, cloud-vs-local conflict resolution, safe slot keys,
 * and portable JSON import/export helpers.
 * No Three.js or DOM globals are required by the pure helpers (easy to unit-test).
 */

export const MAX_CLOUD_SAVE_BYTES = 256 * 1024;
export const CLOUD_SAVE_MIN_INTERVAL_MS = 3200;
export const CURRENT_SAVE_VERSION = 2;

export interface SavePlayerSnapshot {
  name?: string;
  personality?: string;
  bio?: string;
  x?: number;
  z?: number;
  rotY?: number;
  hp?: number;
  maxHp?: number;
  hunger?: number;
  exp?: number;
  nextExp?: number;
  level?: number;
  wood?: number;
  stone?: number;
  food?: number;
  knifeTier?: number;
  hasAxe?: boolean;
  activeTool?: number;
  cabinStage?: number;
  chapter?: number;
  fishCaught?: number;
  woodChopped?: number;
  bossTier?: number;
  swordTier?: number;
  gearVitality?: boolean;
  gearWard?: boolean;
  swiftBoots?: boolean;
  embers?: number;
  fangs?: number;
  silk?: number;
  flares?: number;
  dailyGoals?: unknown;
  cookedFish?: number;
  berryTonic?: number;
  buffRegenTimer?: number;
  buffSpeedTimer?: number;
  perks?: Record<string, number>;
  perksClaimed?: Record<string | number, boolean>;
  mysticGear?: unknown[];
  dailyClaimed?: unknown;
  droppedWeapons?: string[];
  equippedWeapon?: string | null;
  ownedMounts?: string[];
  activeMount?: string | null;
  mounted?: boolean;
  storyShown?: Record<string, boolean>;
}

export interface SaveData {
  version: number;
  saveVersion?: number;
  savedAt: string;
  selectedHero?: 'ranger' | 'scout';
  timeOfDay?: number;
  dayNumber?: number;
  elapsedTime?: number;
  endlessMode?: boolean;
  player: SavePlayerSnapshot;
  worldDeltas?: unknown;
  buildDeltas?: unknown;
  containers?: unknown;
  farmPlots?: unknown;
  respawnAnchor?: { x: number; z: number; label?: string } | null;
  graveMarker?: { x: number; z: number; wood: number; stone: number; food: number } | null;
  sharpStoneCollected?: boolean;
  flare?: { x: number; z: number; timer: number } | null;
  boss?: { x: number; z: number; rotY?: number; hp: number; alive: boolean; respawnTimer?: number } | null;
}

/**
 * Ordered forward-only save migration runner.
 * Safely upgrades older saves lacking saveVersion, buildDeltas, containers, or farmPlots.
 */
export function migrateSaveData(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  if (!src.player || typeof src.player !== 'object') return null;

  const data = { ...src } as unknown as SaveData;
  let ver = Math.max(0, Math.floor(Number(data.saveVersion ?? data.version ?? 0) || 0));

  // v0/v1 -> v2: ensure sandbox fields exist with safe empty defaults
  if (ver < 2) {
    if (!data.buildDeltas || typeof data.buildDeltas !== 'object') data.buildDeltas = {};
    if (!data.containers || typeof data.containers !== 'object') data.containers = {};
    if (!Array.isArray(data.farmPlots)) data.farmPlots = [];
    if (data.respawnAnchor === undefined) data.respawnAnchor = null;
    if (data.graveMarker === undefined) data.graveMarker = null;
    const p = data.player as Record<string, unknown>;
    if (p.hasCabinBed === undefined) p.hasCabinBed = false;
    ver = 2;
  }

  data.saveVersion = CURRENT_SAVE_VERSION;
  data.version = Number(data.version) || 1;
  data.savedAt = typeof data.savedAt === 'string' && data.savedAt ? data.savedAt : new Date().toISOString();
  return data;
}

export type SaveResolution =
  | { kind: 'none' }
  | { kind: 'local'; data: SaveData }
  | { kind: 'cloud'; data: SaveData }
  | { kind: 'conflict'; preferred: 'cloud' | 'local'; cloud: SaveData; local: SaveData };

export type CloudSyncState = 'local' | 'syncing' | 'saved' | 'error';

/** Produces a strict server-safe slot key matching server.py's SAFE_SLOT_RE. */
export function safeSlotKey(selectedServer: string, roomCode: string): string {
  if (selectedServer !== 'private') return 'global';
  const clean = String(roomCode || 'wildbound-1')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32);
  return `room-${clean || 'wildbound-1'}`;
}

export function getSaveUpdatedMs(data: SaveData | null | undefined, serverUpdatedMs = 0): number {
  if (Number.isFinite(serverUpdatedMs) && serverUpdatedMs > 0) return serverUpdatedMs;
  if (!data || typeof data.savedAt !== 'string') return 0;
  const parsed = Date.parse(data.savedAt);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function formatSaveSummary(data: SaveData | null | undefined): string {
  if (!data || !data.player) return 'Empty save';
  const day = Math.max(1, Number(data.dayNumber) || 1);
  const lvl = Math.max(1, Number(data.player.level) || 1);
  return `Day ${day} · Lv ${lvl}`;
}

/** True when two saves differ in meaningful progression fields (not just a few seconds apart). */
export function areSavesMeaningfullyDifferent(a: SaveData, b: SaveData): boolean {
  const pa = a.player || {};
  const pb = b.player || {};
  if ((Number(a.dayNumber) || 1) !== (Number(b.dayNumber) || 1)) return true;
  if ((Number(pa.level) || 1) !== (Number(pb.level) || 1)) return true;
  if ((Number(pa.cabinStage) || 0) !== (Number(pb.cabinStage) || 0)) return true;
  if ((Number(pa.chapter) || 1) !== (Number(pb.chapter) || 1)) return true;
  const mountsA = [...(pa.ownedMounts || [])].sort().join(',');
  const mountsB = [...(pb.ownedMounts || [])].sort().join(',');
  if (mountsA !== mountsB) return true;
  if (Math.abs((Number(pa.wood) || 0) - (Number(pb.wood) || 0)) >= 5) return true;
  if (Math.abs((Number(pa.stone) || 0) - (Number(pb.stone) || 0)) >= 5) return true;
  if (Math.abs((Number(pa.embers) || 0) - (Number(pb.embers) || 0)) >= 5) return true;
  return false;
}

/**
 * Picks which save to load when both cloud and localStorage may exist.
 * - Only emits a conflict prompt when both exist, differ meaningfully, AND timestamps differ by >5s.
 */
export function resolveSaveSource(
  local: SaveData | null,
  cloud: SaveData | null,
  cloudUpdatedMs = 0,
): SaveResolution {
  if (!local && !cloud) return { kind: 'none' };
  if (local && !cloud) return { kind: 'local', data: local };
  if (!local && cloud) return { kind: 'cloud', data: cloud };
  const l = local!;
  const c = cloud!;
  const lMs = getSaveUpdatedMs(l);
  const cMs = getSaveUpdatedMs(c, cloudUpdatedMs);
  const gap = Math.abs(cMs - lMs);
  const preferred: 'cloud' | 'local' = cMs >= lMs ? 'cloud' : 'local';
  if (gap > 5000 && areSavesMeaningfullyDifferent(l, c)) {
    return { kind: 'conflict', preferred, cloud: c, local: l };
  }
  return preferred === 'cloud' ? { kind: 'cloud', data: c } : { kind: 'local', data: l };
}

export function isValidSaveData(raw: unknown): raw is SaveData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const rec = raw as Record<string, unknown>;
  if (!rec.player || typeof rec.player !== 'object' || Array.isArray(rec.player)) return false;
  return true;
}

export function parseImportedSaveJson(text: string): { ok: true; data: SaveData } | { ok: false; error: string } {
  if (!text || text.length > MAX_CLOUD_SAVE_BYTES) {
    return { ok: false, error: 'Save file is empty or exceeds 256 KB.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }
  if (!isValidSaveData(parsed)) {
    return { ok: false, error: 'Missing player save data.' };
  }
  return {
    ok: true,
    data: {
      ...parsed,
      version: Number(parsed.version) || 1,
      savedAt: typeof parsed.savedAt === 'string' && parsed.savedAt ? parsed.savedAt : new Date().toISOString(),
    },
  };
}

export function isSaveWithinSizeLimit(data: SaveData): boolean {
  try {
    const json = JSON.stringify(data);
    return new TextEncoder().encode(json).byteLength <= MAX_CLOUD_SAVE_BYTES;
  } catch {
    return false;
  }
}

export function formatSyncStatusLabel(state: CloudSyncState): string {
  switch (state) {
    case 'saved': return 'Cloud saved';
    case 'syncing': return 'Syncing…';
    case 'error': return 'Sync paused · Local';
    default: return 'Local only';
  }
}

export function downloadSaveJson(filename: string, data: SaveData): boolean {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return false;
  try {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
