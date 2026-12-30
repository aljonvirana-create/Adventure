/** Pure safe-zone capsule, Camp Flare, and collision push-out helpers (strict TS). */

export interface Point2D {
  x: number;
  z: number;
}

export const CAMPFIRE_POS: Point2D = { x: 0, z: 0 };
export const CABIN_POS: Point2D = { x: 8.5, z: -6.5 };
export const SAFE_ZONE_R = 7.0;
export const FLARE_RADIUS = 8.0;

/** Distance from (x, z) to the Campfire <-> Cabin safe-zone segment. */
export function distToSafeSegment(x: number, z: number): number {
  const ax = CAMPFIRE_POS.x;
  const az = CAMPFIRE_POS.z;
  const bx = CABIN_POS.x;
  const bz = CABIN_POS.z;
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lenSq)) : 0;
  return Math.hypot(x - (ax + t * dx), z - (az + t * dz));
}

export function isInsideSafeZone(x: number, z: number, radius = SAFE_ZONE_R): boolean {
  return distToSafeSegment(x, z) <= radius;
}

export function isInsideFlareField(
  x: number,
  z: number,
  flareTimer: number,
  flarePos: Point2D | null,
  radius = FLARE_RADIUS,
): boolean {
  if (flareTimer <= 0 || !flarePos) return false;
  return Math.hypot(x - flarePos.x, z - flarePos.z) <= radius;
}

/** Pushes a circle at `pos` outward from center (cx, cz) to maintain at least `minDist`. */
export function pushOutCircle(pos: Point2D, cx: number, cz: number, minDist: number): void {
  const dx = pos.x - cx;
  const dz = pos.z - cz;
  const dSq = dx * dx + dz * dz;
  if (dSq >= minDist * minDist) return;
  const d = Math.sqrt(dSq);
  if (d > 0.0001) {
    const push = minDist - d;
    pos.x += (dx / d) * push;
    pos.z += (dz / d) * push;
  } else {
    pos.z += minDist;
  }
}

/** Prevents an entity outside a refuge from stepping inside; slides smoothly along the edge. */
export function slideOutsideRefuge(
  prevX: number,
  prevZ: number,
  nextX: number,
  nextZ: number,
  isRefuge: (x: number, z: number) => boolean,
): Point2D {
  if (!isRefuge(nextX, nextZ) || isRefuge(prevX, prevZ)) {
    return { x: nextX, z: nextZ };
  }
  if (!isRefuge(nextX, prevZ)) return { x: nextX, z: prevZ };
  if (!isRefuge(prevX, nextZ)) return { x: prevX, z: nextZ };
  return { x: prevX, z: prevZ };
}
