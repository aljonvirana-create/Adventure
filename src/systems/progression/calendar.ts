/** Start of night in normalized timeOfDay (matches isNightNow() in game.ts). */
export const NIGHT_START = 0.78;

/** Blood moons recur every seventh in-game day and only cover the true night period. */
export function bloodMoonActive(day: number, timeOfDay: number): boolean {
  const isNight = timeOfDay >= NIGHT_START && timeOfDay < 1;
  return day > 0 && day % 7 === 0 && isNight;
}
