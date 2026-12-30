/** Strictly typed compact JSON base blueprint capture, validation, and offset helpers. */
import {
  type BuildPlacement,
  type BuildRotation,
  isBuildableId,
  normalizeBuildRotation,
} from './buildables';

export const BLUEPRINT_VERSION = 1;
export const MAX_BLUEPRINT_PIECES = 64;
export const MAX_BLUEPRINT_JSON_BYTES = 16 * 1024;

export interface BlueprintPiece {
  id: BuildPlacement['id'];
  dx: number;
  dz: number;
  rot: BuildRotation;
  layer?: number;
}

export interface Blueprint {
  version: number;
  name: string;
  pieces: BlueprintPiece[];
}

export function captureBlueprint(
  name: string,
  allPieces: BuildPlacement[],
  anchorGx: number,
  anchorGz: number,
  radiusCells = 4,
): Blueprint {
  const safeName = String(name || 'Camp Blueprint').trim().slice(0, 32) || 'Camp Blueprint';
  const pieces: BlueprintPiece[] = [];
  for (const p of allPieces) {
    if (pieces.length >= MAX_BLUEPRINT_PIECES) break;
    const dx = Math.round(p.gx - anchorGx);
    const dz = Math.round(p.gz - anchorGz);
    if (Math.abs(dx) > radiusCells || Math.abs(dz) > radiusCells) continue;
    const entry: BlueprintPiece = {
      id: p.id,
      dx,
      dz,
      rot: normalizeBuildRotation(p.rot),
    };
    if (p.layer && p.layer > 0) entry.layer = Math.min(2, Math.round(p.layer));
    pieces.push(entry);
  }
  return { version: BLUEPRINT_VERSION, name: safeName, pieces };
}

export function serializeBlueprint(bp: Blueprint): string {
  return JSON.stringify(bp);
}

export function parseBlueprintJson(
  raw: string,
): { ok: true; blueprint: Blueprint } | { ok: false; error: string } {
  if (typeof raw !== 'string' || raw.length === 0) {
    return { ok: false, error: 'Blueprint JSON is empty.' };
  }
  if (raw.length > MAX_BLUEPRINT_JSON_BYTES) {
    return { ok: false, error: 'Blueprint exceeds 16 KB limit.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Blueprint must be a JSON object.' };
  }
  const rec = parsed as Record<string, unknown>;
  if (!Array.isArray(rec.pieces) || rec.pieces.length === 0) {
    return { ok: false, error: 'Blueprint contains no build pieces.' };
  }
  const pieces: BlueprintPiece[] = [];
  const seen = new Set<string>();
  for (const item of rec.pieces) {
    if (pieces.length >= MAX_BLUEPRINT_PIECES) break;
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    if (!isBuildableId(p.id)) continue;
    const dx = Math.round(Number(p.dx));
    const dz = Math.round(Number(p.dz));
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) continue;
    if (Math.abs(dx) > 12 || Math.abs(dz) > 12) continue;
    const layer = Math.max(0, Math.min(2, Math.round(Number(p.layer) || 0)));
    const key = `${dx},${dz},${layer}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const clean: BlueprintPiece = {
      id: p.id,
      dx,
      dz,
      rot: normalizeBuildRotation(p.rot),
    };
    if (layer > 0) clean.layer = layer;
    pieces.push(clean);
  }
  if (pieces.length === 0) {
    return { ok: false, error: 'Blueprint had no valid build pieces.' };
  }
  const name = String(rec.name || 'Imported Blueprint').trim().slice(0, 32) || 'Imported Blueprint';
  return { ok: true, blueprint: { version: BLUEPRINT_VERSION, name, pieces } };
}

export function placeBlueprintAt(
  bp: Blueprint,
  anchorGx: number,
  anchorGz: number,
  rotation: BuildRotation = 0,
): BuildPlacement[] {
  const rot = normalizeBuildRotation(rotation);
  return bp.pieces.map((p) => {
    let dx = p.dx;
    let dz = p.dz;
    for (let i = 0; i < rot; i++) {
      const nextX = -dz;
      const nextZ = dx;
      dx = nextX;
      dz = nextZ;
    }
    const out: BuildPlacement = {
      id: p.id,
      gx: anchorGx + dx,
      gz: anchorGz + dz,
      rot: normalizeBuildRotation(p.rot + rot),
    };
    if (p.layer && p.layer > 0) out.layer = p.layer;
    return out;
  });
}
