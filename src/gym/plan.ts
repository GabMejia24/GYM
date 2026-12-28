import type { Exercise, SessionItem, Week } from '@/gym/types';

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const WEEKDAYS: readonly { weekday: Weekday; name: string; short: string }[] = [
  { weekday: 1, name: 'Lunes', short: 'L' },
  { weekday: 2, name: 'Martes', short: 'M' },
  { weekday: 3, name: 'Miércoles', short: 'X' },
  { weekday: 4, name: 'Jueves', short: 'J' },
  { weekday: 5, name: 'Viernes', short: 'V' },
  { weekday: 6, name: 'Sábado', short: 'S' },
  { weekday: 7, name: 'Domingo', short: 'D' },
];

/** The limit of the database. */
export const MAX_ITEMS = 20;
export const FULL_SESSION = `Una sesión admite hasta ${MAX_ITEMS} ejercicios.`;

/** Rest between sets, in seconds; the limit of the database. */
export const MAX_REST = 600;
export const REST_STEP = 15;

/** To the next multiple of the step, up or down, within the limits. */
export function stepped(value: number, step: number, direction: 1 | -1, min: number, max: number) {
  const next = direction > 0 ? Math.floor(value / step) * step + step : Math.ceil(value / step) * step - step;
  return Math.min(max, Math.max(min, next));
}

/** By the local date of the device. */
export const weekdayOf = (date: Date) => (date.getDay() || 7) as Weekday;

export const daysOf = (week: Week, sessionId: string): number[] =>
  WEEKDAYS.filter(({ weekday }) => week[weekday] === sessionId).map(({ weekday }) => weekday);

/** "el lunes y el jueves". */
export const dayList = (days: number[]) =>
  new Intl.ListFormat('es').format(days.map((day) => `el ${WEEKDAYS[day - 1]!.name.toLowerCase()}`));

/** That changing this session changes other days too; empty when it does not. */
export function sharedNotice(week: Week, sessionId: string, current?: number): string {
  const days = daysOf(week, sessionId);
  if (current === undefined) return days.length > 1 ? `La usas ${dayList(days)}.` : '';
  const others = days.filter((day) => day !== current);
  return others.length ? `También la usas ${dayList(others)}.` : '';
}

const RANGE = { reps: [8, 12], seconds: [30, 60], meters: [20, 40] } as const;

export function newItem(exercise: Pick<Exercise, 'id' | 'measure'>): SessionItem {
  const [repsMin, repsMax] = RANGE[exercise.measure];
  return { id: crypto.randomUUID(), exerciseId: exercise.id, sets: 3, repsMin, repsMax, restSeconds: null };
}
