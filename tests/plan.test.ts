import { describe, expect, it } from 'vitest';
import { addDays } from '../src/core/dates';
import { computePlan, daysForMinutes, recentAverage, type PlanInput } from '../src/core/plan';

const TODAY = '2026-12-04';

function input(over: Partial<PlanInput> = {}): PlanInput {
  return {
    goal: 70_000,
    total: 0,
    today: TODAY,
    deadline: null,
    daily: 0,
    doneToday: 0,
    history: new Map(),
    pacePerMin: 45,
    ...over,
  };
}

describe('objectif avec une date de fin', () => {
  it('70 000 en 70 jours (aujourd’hui compris) : 1 000 par jour', () => {
    const plan = computePlan(input({ deadline: addDays(TODAY, 69) }));
    expect(plan.mode).toBe('deadline');
    expect(plan.daysLeft).toBe(70);
    expect(plan.todayTarget).toBe(1000);
    expect(plan.todayLeft).toBe(1000);
    expect(plan.minutesToday).toBeCloseTo(1000 / 45);
    expect(plan.minutesLeft).toBeCloseTo(70_000 / 45);
  });

  it('la part du jour se calcule sur ce qui restait ce matin : elle ne bouge pas pendant la journée', () => {
    const plan = computePlan(input({ deadline: addDays(TODAY, 69), total: 400, doneToday: 400 }));
    expect(plan.todayTarget).toBe(1000);
    expect(plan.todayLeft).toBe(600);
    expect(plan.remaining).toBe(69_600);
  });

  it('un jour manqué est réparti sur les jours restants', () => {
    // 10 days later with nothing done: 70 000 over 60 days.
    const today = addDays(TODAY, 10);
    const plan = computePlan(input({ today, deadline: addDays(TODAY, 69) }));
    expect(plan.daysLeft).toBe(60);
    expect(plan.todayTarget).toBe(Math.ceil(70_000 / 60));
  });

  it('le dernier jour, tout le reste est pour aujourd’hui ; après la date, l’objectif est en retard', () => {
    const last = computePlan(input({ deadline: TODAY, total: 69_000 }));
    expect(last.daysLeft).toBe(1);
    expect(last.todayTarget).toBe(1000);
    expect(last.overdue).toBe(false);
    const after = computePlan(input({ deadline: addDays(TODAY, -2), total: 69_000 }));
    expect(after.overdue).toBe(true);
    expect(after.todayTarget).toBe(1000);
  });

  it('objectif atteint : plus de part du jour', () => {
    const plan = computePlan(input({ deadline: addDays(TODAY, 5), total: 70_000, doneToday: 300 }));
    expect(plan.reached).toBe(true);
    expect(plan.ratio).toBe(1);
    expect(plan.remaining).toBe(0);
    expect(plan.todayLeft).toBe(0);
    expect(plan.overdue).toBe(false);
  });
});

describe('objectif avec un nombre par jour', () => {
  it('1 000 par jour : date de fin calculée', () => {
    const plan = computePlan(input({ daily: 1000, total: 3000 }));
    expect(plan.mode).toBe('daily');
    expect(plan.todayTarget).toBe(1000);
    // 67 000 left: 1 000 today then 66 more days.
    expect(plan.finishDate).toBe(addDays(TODAY, 66));
  });

  it('la part du jour ne dépasse pas ce qui reste', () => {
    const plan = computePlan(input({ daily: 1000, total: 69_700, doneToday: 0 }));
    expect(plan.todayTarget).toBe(300);
    expect(plan.finishDate).toBe(TODAY);
  });

  it('un nombre par jour sans objectif total reste un rappel quotidien', () => {
    const plan = computePlan(input({ goal: 0, daily: 500, doneToday: 120 }));
    expect(plan.mode).toBe('daily');
    expect(plan.todayLeft).toBe(380);
    expect(plan.finishDate).toBeNull();
    expect(plan.minutesLeft).toBeNull();
  });
});

describe('prévision', () => {
  it('moyenne par jour calendaire sur les 14 derniers jours, aujourd’hui exclu, depuis le premier jour actif', () => {
    const history = new Map<string, number>([
      [addDays(TODAY, -3), 900],
      [addDays(TODAY, -2), 0],
      [addDays(TODAY, -1), 1200],
      [TODAY, 5000],
    ]);
    expect(recentAverage(history, TODAY)).toBe((900 + 0 + 1200) / 3);
    expect(recentAverage(new Map([[TODAY, 300]]), TODAY)).toBeNull();
  });

  it('date de fin à la moyenne récente', () => {
    const history = new Map<string, number>([
      [addDays(TODAY, -2), 1000],
      [addDays(TODAY, -1), 1000],
    ]);
    const plan = computePlan(input({ total: 65_000, history }));
    expect(plan.mode).toBe('free');
    expect(plan.avgPerDay).toBe(1000);
    // 5 000 left at 1 000/day: today + 4 more days.
    expect(plan.forecastDate).toBe(addDays(TODAY, 4));
  });

  it('minutes par jour → nombre de jours', () => {
    expect(daysForMinutes(70_000, 45, 30)).toBe(52);
    expect(daysForMinutes(0, 45, 30)).toBe(0);
    expect(daysForMinutes(10, 45, 0)).toBe(Number.POSITIVE_INFINITY);
  });
});
