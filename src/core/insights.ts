/**
 * Short, concrete sentences built from the numbers ("the assistant").
 * Everything here is computed on the device from the user's own history:
 * no data leaves the phone and nothing is invented.
 */
import type { DayKey } from './dates';
import { fmtDay, fmtDuration, fmtHourRange, fmtInt, fmtPace, plural } from './format';
import type { Plan } from './plan';
import type { Streak } from './stats';

export interface InsightInput {
  today: DayKey;
  plan: Plan;
  pace: number;
  paceMeasured: boolean;
  streak: Streak;
  bestHours: { from: number; to: number; share: number } | null;
}

export interface Insight {
  kind: 'goal' | 'today' | 'forecast' | 'pace' | 'streak' | 'moment';
  text: string;
}

export function buildInsights(i: InsightInput): Insight[] {
  const out: Insight[] = [];
  const p = i.plan;
  const paceWord = i.paceMeasured ? 'à ton rythme' : 'à un rythme estimé';

  if (p.reached) {
    out.push({ kind: 'goal', text: `Objectif atteint : ${fmtInt(p.total)} sur ${fmtInt(p.goal)}. Qu’Allah l’accepte de toi.` });
  } else if (p.goal > 0 && p.minutesLeft !== null) {
    out.push({
      kind: 'goal',
      text: `Il reste ${fmtInt(p.remaining)}, soit environ ${fmtDuration(p.minutesLeft)} de dhikr ${paceWord} (${fmtPace(i.pace)}).`,
    });
  }

  if (!p.reached && p.todayTarget !== null && p.todayLeft !== null) {
    if (p.todayLeft === 0 && p.todayDone > 0) {
      out.push({ kind: 'today', text: `Part du jour faite (${fmtInt(p.todayDone)}). Ce que tu ajoutes allège les jours suivants.` });
    } else if (p.mode === 'deadline' && p.finishDate) {
      const time = p.minutesToday !== null ? `, environ ${fmtDuration(p.minutesToday)}` : '';
      const tail = p.overdue
        ? 'La date prévue est passée : tout le reste est compté pour aujourd’hui.'
        : `Pour finir ${p.daysLeft === 1 ? 'aujourd’hui' : `le ${fmtDay(p.finishDate, i.today)}`} : ${fmtInt(p.todayTarget)} aujourd’hui.`;
      out.push({ kind: 'today', text: `${tail} Encore ${fmtInt(p.todayLeft)}${time}.` });
    } else {
      const time = p.minutesToday !== null ? ` (environ ${fmtDuration(p.minutesToday)})` : '';
      out.push({ kind: 'today', text: `Encore ${fmtInt(p.todayLeft)} pour la part du jour${time}.` });
    }
  }

  if (!p.reached && p.goal > 0) {
    if (p.forecastDate && p.avgPerDay !== null) {
      out.push({
        kind: 'forecast',
        text: `Avec ta moyenne récente (${fmtInt(p.avgPerDay)} par jour), tu finirais ${fmtDay(p.forecastDate, i.today)}.`,
      });
    } else if (p.avgPerDay === null) {
      out.push({ kind: 'forecast', text: 'La prévision apparaîtra après ton premier jour complet.' });
    }
  }

  if (!i.paceMeasured) {
    out.push({ kind: 'pace', text: 'Le rythme est estimé d’après la longueur du dhikr ; il sera mesuré après quelques dizaines de tasbih.' });
  }

  if (i.streak.current >= 2) {
    const tail = i.streak.includesToday ? '' : ' Continue aujourd’hui pour ne pas la casser.';
    out.push({ kind: 'streak', text: `Régularité : ${plural(i.streak.current, 'jour', 'jours')} d’affilée.${tail}` });
  }

  if (i.bestHours && i.bestHours.share >= 0.3) {
    out.push({
      kind: 'moment',
      text: `Ton moment le plus régulier : ${fmtHourRange(i.bestHours.from, i.bestHours.to)} (${Math.round(i.bestHours.share * 100)} % de tes tasbih).`,
    });
  }
  return out;
}
