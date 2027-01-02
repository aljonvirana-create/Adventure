/** Strictly typed elemental/combat skill definitions & pure math helpers. */

export type SkillId = 'thunder' | 'frost' | 'ember' | 'dash';

export interface SkillDef {
  id: SkillId;
  key: '2' | '3' | '4' | '5';
  name: string;
  shortName: string;
  reqLevel: number;
  cooldownSec: number;
  radius: number;
  dmgMult: number;
  flatDmg: number;
  accentHex: string;
  desc: string;
}

export const SKILL_DEFS: readonly SkillDef[] = [
  {
    id: 'thunder',
    key: '2',
    name: 'Thunder Storm',
    shortName: 'Storm',
    reqLevel: 4,
    cooldownSec: 14,
    radius: 11.5,
    dmgMult: 2.3,
    flatDmg: 22,
    accentHex: '#93c5fd',
    desc: 'Calls down jagged lightning strikes across nearby enemies.',
  },
  {
    id: 'frost',
    key: '3',
    name: 'Frost Nova',
    shortName: 'Frost',
    reqLevel: 8,
    cooldownSec: 12,
    radius: 8.5,
    dmgMult: 1.45,
    flatDmg: 14,
    accentHex: '#67e8f9',
    desc: 'Erupts ice spikes around you, slowing enemies for 4s.',
  },
  {
    id: 'ember',
    key: '4',
    name: 'Ember Wave',
    shortName: 'Ember',
    reqLevel: 14,
    cooldownSec: 16,
    radius: 9.5,
    dmgMult: 2.75,
    flatDmg: 28,
    accentHex: '#fb923c',
    desc: 'Sweeping flame ring that blasts enemies back with heavy damage.',
  },
  {
    id: 'dash',
    key: '5',
    name: 'Wind Dash',
    shortName: 'Dash',
    reqLevel: 22,
    cooldownSec: 7,
    radius: 0,
    dmgMult: 0,
    flatDmg: 0,
    accentHex: '#e3b959',
    desc: 'Surges rapidly forward along your aim direction.',
  },
];

export function findSkillDef(id: string | null | undefined): SkillDef | null {
  if (!id) return null;
  return SKILL_DEFS.find((s) => s.id === id) ?? null;
}

export function getUnlockedSkills(level: number): SkillDef[] {
  const lvl = Math.max(1, Math.floor(Number(level) || 1));
  return SKILL_DEFS.filter((s) => lvl >= s.reqLevel);
}

export function getNewlyUnlockedSkill(prevLevel: number, nextLevel: number): SkillDef | null {
  return SKILL_DEFS.find((s) => prevLevel < s.reqLevel && nextLevel >= s.reqLevel) ?? null;
}

export function computeSkillDamage(def: SkillDef, weaponDmg: number): number {
  if (def.dmgMult <= 0 && def.flatDmg <= 0) return 0;
  return Math.max(1, Math.round(weaponDmg * def.dmgMult + def.flatDmg));
}
