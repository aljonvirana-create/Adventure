export const DAILY_GOAL_DEFS = [
  { id: 'wood', label: 'Gather 10 wood', target: 10, reward: 12, xp: 35 },
  { id: 'kills', label: 'Defeat 3 night creatures', target: 3, reward: 16, xp: 45 },
  { id: 'fish', label: 'Catch 2 fish', target: 2, reward: 10, xp: 30 }
] as const;

export type DailyGoalId = (typeof DAILY_GOAL_DEFS)[number]['id'];
export type DailyGoalProgress = Record<DailyGoalId, number>;
export type DailyGoalsState = {
  day: number;
  progress: DailyGoalProgress;
  claimed: DailyGoalId[];
};

export function createDailyGoalsState(day: number): DailyGoalsState {
  return { day, progress: { wood: 0, kills: 0, fish: 0 }, claimed: [] };
}

/** Keep imported/older saves compatible while discarding unknown goal ids. */
export function normalizeDailyGoalsState(value: unknown): DailyGoalsState {
  if (!value || typeof value !== 'object') return createDailyGoalsState(0);

  const saved = value as Record<string, unknown>;
  // Preserve the old Object.assign migration semantics for existing saves.
  const progress = Object.assign(
    { wood: 0, kills: 0, fish: 0 },
    (saved.progress || {}) as object
  ) as DailyGoalProgress;
  const claimed = Array.isArray(saved.claimed)
    ? saved.claimed.filter((id): id is DailyGoalId => DAILY_GOAL_DEFS.some(goal => goal.id === id))
    : [];

  return {
    day: Number(saved.day) || 0,
    progress,
    claimed
  };
}

export function findDailyGoal(id: string) {
  return DAILY_GOAL_DEFS.find(goal => goal.id === id);
}
