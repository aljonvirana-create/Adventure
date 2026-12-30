export const LEVEL_CAP = 100;

/** XP required to advance from the given level. Level 100 has no next tier. */
export function xpRequiredForLevel(level: number): number {
  if (level >= LEVEL_CAP) return Infinity;
  if (level <= 34) return 40 + (level - 1) * 15;
  if (level <= 49) return Math.round(550 * 1.16 ** (level - 35));
  return Math.round(4500 * 1.12 ** (level - 50));
}
