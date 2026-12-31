import type { TrainedWeek } from '@/gym/types';
import { deviceStore } from '@/offline/deviceStore';
import type { Kept } from '@/offline/outbox';
import { isWorkout } from '@/training/documents';
import { completed, monday, offset } from '@/training/progress';

/** Weeks in a row from which a deload is proposed, and from which it is said more clearly. */
export const DUE_FROM = 6;
export const DUE_CLEARLY = 8;

/** What the user decided for a week, by its Monday. Only on this phone: another one goes by the workouts. */
type Choice = { week?: string; on?: boolean; snoozed?: string };

const keyOf = (userId: string) => `entreno:deload:${userId}`;

export function readChoice(userId: string): Choice {
  const kept = deviceStore.read(keyOf(userId));
  return typeof kept === 'object' && kept !== null ? (kept as Choice) : {};
}

export function saveChoice(userId: string, change: Choice) {
  deviceStore.set(keyOf(userId), JSON.stringify({ ...readChoice(userId), ...change }));
}

/** The weeks trained that the server told of, with the workouts still on the phone: whether each had a deload. */
export function trainedWeeks(docs: Kept[], weeks: TrainedWeek[] = []): Map<string, boolean> {
  const found = new Map(weeks.map(({ week, deload }) => [week, deload]));
  for (const { body } of docs.filter(isWorkout)) {
    if (!completed(body)) continue;
    const week = monday(body.date);
    found.set(week, !!found.get(week) || !!body.deload);
  }
  return found;
}

/** Whether a workout of that day is a deload: as decided for its week, else as the others of the week. */
export function isDeload(choice: Choice, trained: Map<string, boolean>, date: string): boolean {
  const week = monday(date);
  return choice.week === week && choice.on !== undefined ? choice.on : !!trained.get(week);
}

/** The weeks in a row with some workout since the last deload, before the week of `date`. */
export function weeksWithoutDeload(trained: Map<string, boolean>, date: string): number {
  const week = monday(date);
  let count = 0;
  while (trained.get(offset(week, -7 * (count + 1))) === false) count++;
  return count;
}
