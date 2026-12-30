/** Strictly typed deterministic farming / berry crop plot helpers. */

export const FARM_GROW_SECONDS = 45;
export const FARM_MAX_PLOTS = 24;
export const FARM_PLANT_COST_WOOD = 2;
export const FARM_HARVEST_FOOD = 2;

export interface FarmPlot {
  id: string;
  x: number;
  z: number;
  /** Elapsed game-seconds remaining until ready to harvest (0 = mature). */
  remainingSec: number;
  ready: boolean;
}

export function makeFarmPlot(x: number, z: number, nowId = `${Math.round(x)},${Math.round(z)}`): FarmPlot {
  return {
    id: nowId,
    x: Number(x.toFixed(2)),
    z: Number(z.toFixed(2)),
    remainingSec: FARM_GROW_SECONDS,
    ready: false,
  };
}

export function tickFarmPlots(plots: FarmPlot[], dt: number): void {
  const step = Math.max(0, dt);
  if (step === 0) return;
  for (const p of plots) {
    if (p.ready) continue;
    p.remainingSec = Math.max(0, p.remainingSec - step);
    if (p.remainingSec <= 0) p.ready = true;
  }
}

export function harvestFarmPlot(plot: FarmPlot): number {
  if (!plot.ready) return 0;
  plot.ready = false;
  plot.remainingSec = FARM_GROW_SECONDS;
  return FARM_HARVEST_FOOD;
}

export function normalizeFarmPlots(raw: unknown): FarmPlot[] {
  if (!Array.isArray(raw)) return [];
  const out: FarmPlot[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= FARM_MAX_PLOTS) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const x = Number(rec.x);
    const z = Number(rec.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (Math.abs(x) > 4000 || Math.abs(z) > 4000) continue;
    const id = `${Math.round(x * 10) / 10},${Math.round(z * 10) / 10}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const rem = Math.max(0, Math.min(FARM_GROW_SECONDS, Number(rec.remainingSec) || 0));
    const ready = Boolean(rec.ready) || rem <= 0;
    out.push({ id, x, z, remainingSec: ready ? 0 : rem, ready });
  }
  return out;
}
