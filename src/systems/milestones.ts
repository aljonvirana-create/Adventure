import { MOUNT_DEFS } from './mounts';
import { MARKET_ITEMS } from './market';
import { LEVEL_CAP } from './progression/levels';

export interface NextMilestone {
  level: number;
  label: string;
}

const PERK_LEVELS = [25, 50, 75] as const;

/**
 * Computes the next tangible progression milestone so players stay motivated
 * across the entire Lv 1 -> 100 endless survival curve (and beyond).
 */
export function getNextMilestone(
  level: number,
  ownedMounts: readonly string[] = [],
  perksClaimed: Record<number, boolean> = {},
  bossTier = 0,
): NextMilestone | null {
  const candidates: NextMilestone[] = [];

  for (const lvl of PERK_LEVELS) {
    if (!perksClaimed[lvl] && lvl > level) {
      candidates.push({ level: lvl, label: `Lv ${lvl} Milestone Perk` });
    }
  }
  for (const mt of MOUNT_DEFS) {
    if (mt.reqLevel > level && !ownedMounts.includes(mt.id)) {
      candidates.push({ level: mt.reqLevel, label: `${mt.name} (Mount)` });
    }
  }
  for (const it of MARKET_ITEMS) {
    if (it.reqLevel > level && it.id !== 'flare') {
      candidates.push({ level: it.reqLevel, label: it.name });
    }
  }
  if (level < LEVEL_CAP) {
    candidates.push({ level: LEVEL_CAP, label: 'Level 100 Mastery' });
  }

  if (candidates.length === 0) {
    return { level: LEVEL_CAP, label: `Alpha Boar Tier ${bossTier + 1}` };
  }
  candidates.sort((a, b) => a.level - b.level);
  return candidates[0];
}
