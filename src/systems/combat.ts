export type NightCreature = 'spider' | 'boar';

export function nightCreatureMaxHp(creature: NightCreature, playerLevel: number): number {
  return creature === 'spider' ? 24 + playerLevel * 2 : 55 + playerLevel * 4;
}

export function nightCreatureDamage(creature: NightCreature, playerLevel: number, bloodMoon: boolean): number {
  const baseDamage = creature === 'spider'
    ? 6 + Math.floor(playerLevel / 20)
    : 11 + Math.floor(playerLevel / 15);
  return baseDamage + (bloodMoon ? 2 : 0);
}
