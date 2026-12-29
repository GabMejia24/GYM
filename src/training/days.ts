import { localDate } from '@/training/workout';

/** "Hoy", "Ayer" or "Jueves, 7 de enero". `date` is a local YYYY-MM-DD. */
export function dayName(date: string, today: Date): string {
  if (date === localDate(today)) return 'Hoy';
  if (date === dayBefore(today)) return 'Ayer';
  const text = new Date(`${date}T12:00`).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  return text[0]!.toUpperCase() + text.slice(1);
}

/**
 * Within the 60 days of steps the server reads again, so what is noted can be seen and corrected. One
 * short of them: its day is that of UTC, which west of it is already tomorrow in the evening.
 */
const DAYS_BACK = 58;

export const earliestDay = (today: Date) =>
  localDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - DAYS_BACK));

/** The day before, which is the last one a past workout can be of. */
export const dayBefore = (today: Date) =>
  localDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1));

/** Why a day cannot be noted; empty when it can. */
export function dateProblem(date: string, today: Date): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > localDate(today)) return 'Elige una fecha de hoy o anterior.';
  return date < earliestDay(today) ? `Elige una fecha de los últimos ${DAYS_BACK + 1} días.` : '';
}
