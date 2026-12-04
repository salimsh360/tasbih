/**
 * Goal planning: today's target, finish date, forecast and time left.
 * The daily target adapts every day: what is left is spread over the days left,
 * so a missed day is absorbed automatically (and a good day lowers the next ones).
 */
import { addDays, diffDays, type DayKey } from './dates';

export type PlanMode = 'deadline' | 'daily' | 'free' | 'none';

export interface PlanInput {
  goal: number;
  total: number;
  today: DayKey;
  deadline: DayKey | null;
  daily: number;
  /** Count done today for the current goal. */
  doneToday: number;
  /** Daily counts of the current goal (net). */
  history: ReadonlyMap<DayKey, number>;
  /** Tasbih per minute, measured or estimated. */
  pacePerMin: number | null;
}

export interface Plan {
  mode: PlanMode;
  goal: number;
  total: number;
  remaining: number;
  /** 0…1 */
  ratio: number;
  reached: boolean;
  todayTarget: number | null;
  todayDone: number;
  todayLeft: number | null;
  /** Deadline mode: days left including today. */
  daysLeft: number | null;
  overdue: boolean;
  /** End of the plan (the deadline, or computed from the daily target). */
  finishDate: DayKey | null;
  /** Average per calendar day over the recent days (today excluded). */
  avgPerDay: number | null;
  /** Finish date if the recent average is kept. */
  forecastDate: DayKey | null;
  /** Time of dhikr left for the whole goal, at the given pace. */
  minutesLeft: number | null;
  /** Time of dhikr left for today's target. */
  minutesToday: number | null;
}

export const FORECAST_WINDOW_DAYS = 14;

/** Average per calendar day over the last `window` full days before today, since the first active day. */
export function recentAverage(history: ReadonlyMap<DayKey, number>, today: DayKey, window = FORECAST_WINDOW_DAYS): number | null {
  let first: DayKey | null = null;
  for (const [day, n] of history) {
    if (n > 0 && day < today && (first === null || day < first)) first = day;
  }
  if (first === null) return null;
  const span = Math.min(window, diffDays(first, today));
  if (span <= 0) return null;
  let sum = 0;
  for (let k = 1; k <= span; k++) sum += Math.max(0, history.get(addDays(today, -k)) ?? 0);
  return sum / span;
}

export function computePlan(input: PlanInput): Plan {
  const goal = Math.max(0, Math.floor(input.goal));
  const total = Math.max(0, Math.floor(input.total));
  const daily = Math.max(0, Math.floor(input.daily));
  const todayDone = Math.max(0, Math.floor(input.doneToday));
  const remaining = goal > 0 ? Math.max(0, goal - total) : 0;
  const reached = goal > 0 && total >= goal;
  const ratio = goal > 0 ? Math.min(1, total / goal) : 0;
  // What was left this morning: it is what today's share is computed from.
  const leftThisMorning = goal > 0 ? Math.min(goal, remaining + todayDone) : 0;

  let mode: PlanMode;
  if (goal > 0) mode = input.deadline ? 'deadline' : daily > 0 ? 'daily' : 'free';
  else mode = daily > 0 ? 'daily' : 'none';

  let todayTarget: number | null = null;
  let daysLeft: number | null = null;
  let overdue = false;
  let finishDate: DayKey | null = null;

  if (mode === 'deadline' && input.deadline) {
    const days = diffDays(input.today, input.deadline) + 1;
    overdue = days < 1 && !reached;
    daysLeft = Math.max(1, days);
    todayTarget = Math.ceil(leftThisMorning / daysLeft);
    finishDate = input.deadline;
  } else if (mode === 'daily') {
    if (goal > 0) {
      todayTarget = Math.min(daily, leftThisMorning);
      const afterToday = remaining - Math.max(0, todayTarget - todayDone);
      finishDate = addDays(input.today, Math.ceil(Math.max(0, afterToday) / daily));
    } else {
      todayTarget = daily;
    }
  }

  const todayLeft = todayTarget === null ? null : Math.max(0, todayTarget - todayDone);
  const avgPerDay = goal > 0 ? recentAverage(input.history, input.today) : null;
  const forecastDate =
    goal > 0 && !reached && avgPerDay !== null && avgPerDay > 0
      ? addDays(input.today, Math.max(0, Math.ceil(remaining / avgPerDay) - 1))
      : null;
  const pace = input.pacePerMin !== null && input.pacePerMin > 0 ? input.pacePerMin : null;

  return {
    mode,
    goal,
    total,
    remaining,
    ratio,
    reached,
    todayTarget,
    todayDone,
    todayLeft,
    daysLeft,
    overdue,
    finishDate,
    avgPerDay,
    forecastDate,
    minutesLeft: pace && goal > 0 ? remaining / pace : null,
    minutesToday: pace && todayLeft !== null ? todayLeft / pace : null,
  };
}

/** Days needed to finish `remaining` with `minutesPerDay` of dhikr a day. */
export function daysForMinutes(remaining: number, pacePerMin: number, minutesPerDay: number): number {
  const perDay = pacePerMin * minutesPerDay;
  if (remaining <= 0) return 0;
  if (perDay <= 0) return Number.POSITIVE_INFINITY;
  return Math.ceil(remaining / perDay);
}
