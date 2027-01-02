import assert from 'node:assert/strict';
import {
  LEVEL_CAP,
  NIGHT_START,
  bloodMoonActive,
  createDailyGoalsState,
  normalizeDailyGoalsState,
  xpRequiredForLevel,
} from '../src/systems/progression';
import { nightCreatureDamage, nightCreatureMaxHp } from '../src/systems/combat';
import {
  MARKET_ITEMS,
  canAffordCost,
  getDailyDeals,
  getDiscountedCost,
  getSalvageValue,
  rollMysticGear,
} from '../src/systems/market';
import {
  MOUNT_DEFS,
  findMountDef,
  getMountSpeedBonus,
  normalizeMountState,
} from '../src/systems/mounts';
import { WEAPON_DROPS, rollFarmDrop } from '../src/systems/drops';
import { getNextMilestone } from '../src/systems/milestones';
import {
  resetStorageWarnings,
  safeGetItem,
  safeSetItem,
  saveKeyFor,
  setStorageWarningHandler,
} from '../src/systems/storage';
import {
  CURRENT_SAVE_VERSION,
  MAX_CLOUD_SAVE_BYTES,
  areSavesMeaningfullyDifferent,
  formatSaveSummary,
  formatSyncStatusLabel,
  migrateSaveData,
  parseImportedSaveJson,
  resolveSaveSource,
  safeSlotKey,
} from '../src/systems/save';
import {
  chestKeyFor,
  emptyResourceBag,
  normalizeContainers,
  totalContainerItems,
  transferResource,
} from '../src/systems/containers';
import {
  FARM_GROW_SECONDS,
  FARM_HARVEST_FOOD,
  harvestFarmPlot,
  makeFarmPlot,
  normalizeFarmPlots,
  tickFarmPlots,
} from '../src/systems/farming';
import {
  captureBlueprint,
  parseBlueprintJson,
  placeBlueprintAt,
  serializeBlueprint,
} from '../src/systems/blueprints';
import {
  isInsideFlareField,
  isInsideSafeZone,
  pushOutCircle,
  slideOutsideRefuge,
} from '../src/world/collision';
import { resolveWebSocketUrl } from '../src/systems/network';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/systems/settings';
import {
  SKILL_DEFS,
  computeSkillDamage,
  findSkillDef,
  getNewlyUnlockedSkill,
  getUnlockedSkills,
} from '../src/systems/skills';
import {
  PERSONALITY_DEFS,
  findPersonalityDef,
  normalizeProfile,
  sanitizeBio,
  sanitizeHeroName,
} from '../src/systems/profile';
import {
  BUILD_GRID_SIZE,
  BUILDABLES,
  buildCellKey,
  canAffordBuildable,
  findBuildable,
  flattenBuildDeltas,
  getRotatedHalfExtents,
  gridToWorld,
  normalizeBuildDeltas,
  normalizeBuildRotation,
  snapToBuildGrid,
} from '../src/systems/buildables';
import {
  CHUNK_SIZE,
  RIVER_X,
  chunkHasRiver,
  generateChunkData,
  getBiomeForCoords,
  getDeltaTimer,
  getGroundY,
  normalizeWorldDeltas,
  riverCenterX,
  setDeltaEntry,
  worldToChunk,
} from '../src/world/chunks';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS  ${name}`);
}

test('XP curve matches endless Lv100 tiers', () => {
  assert.equal(LEVEL_CAP, 100);
  assert.equal(xpRequiredForLevel(1), 40);
  assert.equal(xpRequiredForLevel(34), 40 + 33 * 15);
  assert.equal(xpRequiredForLevel(35), 550);
  assert.ok(xpRequiredForLevel(49) > xpRequiredForLevel(35));
  assert.equal(xpRequiredForLevel(50), 4500);
  assert.ok(xpRequiredForLevel(99) > 1_000_000);
  assert.equal(xpRequiredForLevel(100), Infinity);
});

test('Blood Moon only triggers on real nights of every 7th day', () => {
  assert.equal(NIGHT_START, 0.78);
  assert.equal(bloodMoonActive(7, 0.2), false, 'Morning must never be Blood Moon');
  assert.equal(bloodMoonActive(7, 0.5), false, 'Midday must never be Blood Moon');
  assert.equal(bloodMoonActive(7, 0.7), false, 'Dusk must never be Blood Moon');
  assert.equal(bloodMoonActive(7, 0.78), true, 'Night start on Day 7 is Blood Moon');
  assert.equal(bloodMoonActive(7, 0.92), true, 'Deep night on Day 7 is Blood Moon');
  assert.equal(bloodMoonActive(6, 0.9), false, 'Day 6 night is not Blood Moon');
  assert.equal(bloodMoonActive(14, 0.85), true, 'Day 14 night is Blood Moon');
});

test('Daily goals normalize safely', () => {
  const fresh = createDailyGoalsState(3);
  assert.equal(fresh.day, 3);
  assert.deepEqual(fresh.claimed, []);
  const norm = normalizeDailyGoalsState({ day: 5, progress: { wood: 4 }, claimed: ['wood', 'bogus'] });
  assert.equal(norm.day, 5);
  assert.equal(norm.progress.wood, 4);
  assert.equal(norm.progress.fish, 0);
  assert.deepEqual(norm.claimed, ['wood']);
});

test('Combat scaling increases cleanly with level and Blood Moon', () => {
  assert.ok(nightCreatureMaxHp('boar', 10) > nightCreatureMaxHp('spider', 10));
  assert.ok(nightCreatureDamage('spider', 20, true) === nightCreatureDamage('spider', 20, false) + 2);
});

test('Market daily deals are deterministic and apply valid discounts', () => {
  const a = getDailyDeals(4);
  const b = getDailyDeals(4);
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  const item = MARKET_ITEMS.find((i) => i.id === a[0].id)!;
  const discounted = getDiscountedCost(item, 4, { day: 4, ids: [] });
  assert.ok(canAffordCost({ wood: 999, stone: 999, fangs: 99, silk: 99 }, discounted));
  assert.equal(getSalvageValue('Mythic'), 150);
  const rolled = rollMysticGear(() => 0.1);
  assert.ok(rolled.name.length > 0);
});

test('Mount definitions, bonuses, and save normalization', () => {
  assert.equal(MOUNT_DEFS.length, 4);
  assert.equal(findMountDef('dragon')?.canFlyOverWater, true);
  assert.equal(findMountDef('horse')?.canFlyOverWater, false);
  assert.equal(getMountSpeedBonus('bike', true), 0.55);
  assert.equal(getMountSpeedBonus('bike', false), 0);
  const norm = normalizeMountState(['horse', 'bogus', 'horse'], 'dragon', true);
  assert.deepEqual(norm.ownedMounts, ['horse']);
  assert.equal(norm.activeMount, 'horse');
  assert.equal(norm.mounted, true);
});

test('Drops table has valid sources and deterministic roll', () => {
  assert.ok(WEAPON_DROPS.length >= 10);
  const hit = rollFarmDrop('tree', 1.0, () => 0.0);
  assert.ok(hit && hit.kind === 'weapon');
  const miss = rollFarmDrop('tree', 1.0, () => 0.99);
  assert.equal(miss, null);
});

test('Next milestone advances across Lv 1 -> 100+', () => {
  assert.equal(getNextMilestone(1, [], {}, 0)?.level, 5);
  assert.equal(getNextMilestone(24, ['bike', 'horse', 'wolf'], {}, 0)?.level, 25);
  assert.equal(getNextMilestone(74, ['bike', 'horse', 'wolf', 'dragon'], { 25: true, 50: true }, 0)?.level, 75);
  assert.equal(getNextMilestone(100, ['bike', 'horse', 'wolf', 'dragon'], { 25: true, 50: true, 75: true }, 2)?.label, 'Alpha Boar Tier 3');
});

test('Deterministic chunks, exact camp river channel, biomes, and deltas', () => {
  assert.equal(CHUNK_SIZE, 40);
  assert.equal(riverCenterX(0), RIVER_X);
  assert.equal(riverCenterX(-22), RIVER_X);
  assert.equal(riverCenterX(22), RIVER_X);
  assert.equal(chunkHasRiver(0, 0), true);
  assert.deepEqual(worldToChunk(0, 0), { cx: 0, cz: 0 });
  assert.equal(getBiomeForCoords(0, 0).id, 'safe_forest');
  assert.ok(['deep_woods', 'rocky_highlands'].includes(getBiomeForCoords(110, 0).id));
  assert.ok(['elder_grove', 'ancient_ruins'].includes(getBiomeForCoords(240, 0).id));

  const c1 = generateChunkData(2, -1);
  const c2 = generateChunkData(2, -1);
  assert.deepEqual(c1, c2);

  const deltas: Record<string, { t?: Record<string, number> }> = {};
  setDeltaEntry(deltas, '0,0', 't', 3, 18.4);
  assert.equal(getDeltaTimer(deltas, '0,0', 't', 3), 18.4);
  setDeltaEntry(deltas, '0,0', 't', 3, 0);
  assert.equal(Object.keys(normalizeWorldDeltas(deltas)).length, 0);
});

test('Safe storage handles thrown QuotaExceededError gracefully', () => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let warningMsg = '';
  resetStorageWarnings();
  setStorageWarningHandler((_k, msg) => { warningMsg = msg; });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem() { throw new Error('SecurityError'); },
      setItem() { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; },
      removeItem() { throw new Error('blocked'); },
    },
  });
  try {
    assert.equal(safeGetItem('k'), null);
    assert.equal(safeSetItem('k', 'v'), false);
    assert.ok(warningMsg.length > 0);
    assert.equal(saveKeyFor('My Hero!!'), 'wildbound_save_my_hero');
  } finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
    setStorageWarningHandler(null);
    resetStorageWarnings();
  }
});

test('Cloud save slot keys, conflict detection, and JSON import validation', () => {
  assert.equal(safeSlotKey('global', ''), 'global');
  assert.equal(safeSlotKey('private', 'My Room!!'), 'room-my-room');
  assert.equal(formatSyncStatusLabel('saved'), 'Cloud saved');
  assert.equal(formatSyncStatusLabel('local'), 'Local only');

  const base = {
    version: 1,
    savedAt: '2026-12-29T00:00:00.000Z',
    dayNumber: 2,
    player: { level: 5, wood: 10, stone: 8, cabinStage: 1, ownedMounts: ['bike'] },
  };
  const newerSame = {
    ...base,
    savedAt: '2026-12-29T00:00:10.000Z',
    player: { ...base.player, wood: 11 },
  };
  assert.equal(areSavesMeaningfullyDifferent(base, newerSame), false);
  assert.equal(resolveSaveSource(base, newerSame).kind, 'cloud');

  const diverged = {
    ...base,
    savedAt: '2026-12-29T00:05:00.000Z',
    dayNumber: 4,
    player: { ...base.player, level: 12, ownedMounts: ['bike', 'horse'] },
  };
  assert.equal(areSavesMeaningfullyDifferent(base, diverged), true);
  const res = resolveSaveSource(base, diverged);
  assert.equal(res.kind, 'conflict');
  if (res.kind === 'conflict') {
    assert.equal(res.preferred, 'cloud');
    assert.equal(formatSaveSummary(res.cloud), 'Day 4 · Lv 12');
  }

  assert.equal(parseImportedSaveJson('{bad json').ok, false);
  assert.equal(parseImportedSaveJson(JSON.stringify({ nope: 1 })).ok, false);
  assert.equal(parseImportedSaveJson('x'.repeat(MAX_CLOUD_SAVE_BYTES + 10)).ok, false);
  const valid = parseImportedSaveJson(JSON.stringify(diverged));
  assert.equal(valid.ok, true);
});

test('Survivor profile normalization, sanitization, and personality defs', () => {
  assert.equal(PERSONALITY_DEFS.length, 4);
  assert.equal(sanitizeHeroName('  Aljon   King  ', 'Ranger'), 'Aljon King');
  assert.equal(sanitizeHeroName('   ', 'Scout'), 'Scout');
  assert.equal(sanitizeBio('Line1\nLine2   ' + 'x'.repeat(60)).length, 48);
  assert.equal(findPersonalityDef('bogus').id, 'brave');
  assert.equal(findPersonalityDef('witty').label, 'Witty');
  const norm = normalizeProfile({ name: '  Hero  ', hero: 'scout', personality: 'cheerful', bio: 'Stay warm' });
  assert.deepEqual(norm, { name: 'Hero', hero: 'scout', personality: 'cheerful', bio: 'Stay warm' });
});

test('Buildables catalog, grid snapping, rotation, and cost checks', () => {
  assert.equal(BUILD_GRID_SIZE, 2);
  assert.equal(BUILDABLES.length, 9);
  for (const b of BUILDABLES) {
    assert.ok(b.maxHp > 0, `${b.id} maxHp must be > 0`);
    assert.ok(b.height > 0, `${b.id} height must be > 0`);
    assert.ok(Object.values(b.cost).some((v) => typeof v === 'number' && v > 0), `${b.id} must have a cost`);
  }
  const wall = findBuildable('wall_wood')!;
  assert.ok(wall && wall.blocksMovement);
  assert.equal(findBuildable('nonexistent'), null);
  assert.equal(canAffordBuildable({ wood: 2 }, wall), false);
  assert.equal(canAffordBuildable({ wood: 3 }, wall), true);

  assert.deepEqual(snapToBuildGrid(3.1, -1.9), { gx: 2, gz: -1, wx: 4, wz: -2 });
  assert.deepEqual(gridToWorld(2, -1), { x: 4, z: -2 });
  assert.equal(buildCellKey(2, -1, 1), '2,-1,1');
  assert.equal(normalizeBuildRotation(-1), 3);
  assert.equal(normalizeBuildRotation(5), 1);

  const ext0 = getRotatedHalfExtents(wall, 0);
  const ext1 = getRotatedHalfExtents(wall, 1);
  assert.equal(ext0.hx, ext1.hz);
  assert.equal(ext0.hz, ext1.hx);
});

test('buildDeltas normalization is backward-compatible and rejects invalid entries', () => {
  assert.deepEqual(normalizeBuildDeltas(undefined), {});
  assert.deepEqual(normalizeBuildDeltas(null), {});
  assert.deepEqual(normalizeBuildDeltas([]), {});

  const clean = normalizeBuildDeltas({
    '0,0': [
      { id: 'floor', gx: 1, gz: 2, rot: 0 },
      { id: 'floor', gx: 1, gz: 2, rot: 1 }, // duplicate cell dropped
      { id: 'door', gx: 2, gz: 2, rot: 3, open: true },
      { id: 'bogus_piece', gx: 3, gz: 3, rot: 0 },
      { id: 'wall_wood', gx: 99999, gz: 0, rot: 0 },
    ],
    'bad-key': [{ id: 'fence', gx: 0, gz: 0, rot: 0 }],
  });
  const flat = flattenBuildDeltas(clean);
  assert.equal(flat.length, 2);
  assert.equal(flat[0].id, 'floor');
  assert.equal(flat[1].id, 'door');
  assert.equal(flat[1].open, true);
});

test('Deterministic getGroundY keeps camp clearing & river flat, hills outside', () => {
  assert.equal(getGroundY(0, 0), 0);
  assert.equal(getGroundY(8.5, -6.5), 0);
  assert.equal(getGroundY(15, -10), 0);
  assert.equal(getGroundY(RIVER_X, 0), 0);
  assert.equal(getGroundY(riverCenterX(80), 80), 0);
  assert.equal(getGroundY(100, 100), getGroundY(100, 100));
  const hillSamples = [getGroundY(110, 0), getGroundY(0, 120), getGroundY(-130, 90), getGroundY(140, -80)];
  assert.ok(hillSamples.some((y) => Math.abs(y) > 0.05), 'outer terrain should have gentle elevation');
  for (const y of hillSamples) {
    assert.ok(y >= -0.35 && y <= 2.6, `outer terrain y=${y} should stay gentle`);
  }
});

test('Container storage transfers and normalization stay safe', () => {
  const playerBag = { wood: 10, stone: 4, food: 2, fangs: 0, silk: 0, embers: 5 };
  const chest = emptyResourceBag();
  const res1 = transferResource(playerBag, chest, 'wood', 'toChest', 7);
  assert.equal(res1.moved, 7);
  assert.equal(playerBag.wood, 3);
  assert.equal(chest.wood, 7);
  const res2 = transferResource(playerBag, chest, 'wood', 'toChest', 50);
  assert.equal(res2.moved, 3);
  assert.equal(playerBag.wood, 0);
  assert.equal(chest.wood, 10);
  const res3 = transferResource(playerBag, chest, 'wood', 'toPlayer', 4);
  assert.equal(res3.moved, 4);
  assert.equal(totalContainerItems(chest), 6);
  const key = chestKeyFor(2, -3, 0);
  const norm = normalizeContainers({ [key]: { wood: 5, bogus: 9 }, 'bad-key': { wood: 1 } });
  assert.deepEqual(Object.keys(norm), [key]);
  assert.equal(norm[key].wood, 5);
});

test('Farming plots grow deterministically, harvest, and normalize', () => {
  const plot = makeFarmPlot(12, -4);
  assert.equal(plot.ready, false);
  assert.equal(harvestFarmPlot(plot), 0);
  tickFarmPlots([plot], FARM_GROW_SECONDS / 2);
  assert.equal(plot.ready, false);
  tickFarmPlots([plot], FARM_GROW_SECONDS);
  assert.equal(plot.ready, true);
  assert.equal(harvestFarmPlot(plot), FARM_HARVEST_FOOD);
  assert.equal(plot.ready, false);
  assert.equal(plot.remainingSec, FARM_GROW_SECONDS);
  const norm = normalizeFarmPlots([{ x: 10, z: 10, remainingSec: 0 }, { x: 99999, z: 0 }]);
  assert.equal(norm.length, 1);
  assert.equal(norm[0].ready, true);
});

test('Base blueprints capture, validate, serialize, and rotate', () => {
  const bp = captureBlueprint('Watchtower', [
    { id: 'floor', gx: 10, gz: 10, rot: 0 },
    { id: 'wall_wood', gx: 11, gz: 10, rot: 0 },
    { id: 'fence', gx: 99, gz: 99, rot: 0 }, // outside radius
  ], 10, 10, 4);
  assert.equal(bp.pieces.length, 2);
  const parsed = parseBlueprintJson(serializeBlueprint(bp));
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    const placed = placeBlueprintAt(parsed.blueprint, 20, 30, 1);
    assert.equal(placed.length, 2);
    assert.equal(placed[1].gx, 20);
    assert.equal(placed[1].gz, 31);
    assert.equal(placed[1].rot, 1);
  }
  assert.equal(parseBlueprintJson('{"pieces":[{"id":"bad","dx":0,"dz":0}]}').ok, false);
});

test('Save migrations upgrade older saves to CURRENT_SAVE_VERSION without data loss', () => {
  assert.equal(CURRENT_SAVE_VERSION, 2);
  const old = { version: 1, dayNumber: 5, player: { level: 12, wood: 40 } };
  const mig = migrateSaveData(old);
  assert.ok(mig);
  assert.equal(mig.saveVersion, 2);
  assert.equal(mig.player.level, 12);
  assert.equal(mig.player.wood, 40);
  assert.deepEqual(mig.buildDeltas, {});
  assert.deepEqual(mig.containers, {});
  assert.deepEqual(mig.farmPlots, []);
  assert.equal(migrateSaveData({ nope: 1 }), null);
});

test('Safe-zone capsule, flare field, collision push-out, and WS URL upgrade', () => {
  assert.equal(isInsideSafeZone(0, 0), true);
  assert.equal(isInsideSafeZone(8.5, -6.5), true);
  assert.equal(isInsideSafeZone(30, 30), false);
  assert.equal(isInsideFlareField(40, 40, 20, { x: 42, z: 41 }), true);
  assert.equal(isInsideFlareField(40, 40, 0, { x: 42, z: 41 }), false);
  const pos = { x: 0.5, z: 0 };
  pushOutCircle(pos, 0, 0, 2);
  assert.ok(pos.x >= 1.99);
  const slid = slideOutsideRefuge(10, 10, 6, 0, (x, z) => isInsideSafeZone(x, z));
  assert.equal(isInsideSafeZone(slid.x, slid.z), false);
  assert.equal(resolveWebSocketUrl(undefined, 'https:', 'example.com'), 'wss://example.com/ws');
  assert.equal(resolveWebSocketUrl(undefined, 'http:', 'localhost:5173'), 'ws://localhost:5173/ws');
  assert.equal(resolveWebSocketUrl('wss://custom.host/ws', 'http:', 'localhost:5173'), 'wss://custom.host/ws');
});

test('Settings normalize cameraView safely with backward-compatible default', () => {
  assert.equal(DEFAULT_SETTINGS.cameraView, 'third');
  assert.equal(normalizeSettings(undefined).cameraView, 'third');
  assert.equal(normalizeSettings({ cameraView: 'first' }).cameraView, 'first');
  assert.equal(normalizeSettings({ cameraView: 'invalid_mode' }).cameraView, 'third');
  assert.equal(normalizeSettings({ cameraSensitivity: 99 }).cameraSensitivity, 2.0);
});

test('Unlockable skills scale damage and unlock cleanly across levels', () => {
  assert.equal(SKILL_DEFS.length, 4);
  assert.deepEqual(SKILL_DEFS.map((s) => s.key), ['2', '3', '4', '5']);
  assert.equal(findSkillDef('thunder')?.reqLevel, 4);
  assert.equal(getUnlockedSkills(1).length, 0);
  assert.equal(getUnlockedSkills(4).length, 1);
  assert.equal(getUnlockedSkills(25).length, 4);
  assert.equal(getNewlyUnlockedSkill(3, 4)?.id, 'thunder');
  assert.equal(getNewlyUnlockedSkill(4, 5), null);
  assert.ok(computeSkillDamage(findSkillDef('thunder')!, 20) > 20);
  assert.equal(computeSkillDamage(findSkillDef('dash')!, 20), 0);
});

console.log(`\nALL ${passed} SANITY CHECKS PASSED`);
