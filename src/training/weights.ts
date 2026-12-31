import type { Exercise, Unit } from '@/gym/types';
import type { LastTime, Target, WorkoutExercise } from '@/training/types';
import { needsWeight } from '@/training/workout';

const KG_PER_LB = 0.45359237;

/** The most the server takes, in either unit. */
export const MAX_WEIGHT = 2000;

export function toUnit(weight: number, from: Unit, to: Unit): number {
  if (from === to) return weight;
  const converted = from === 'kg' ? weight / KG_PER_LB : weight * KG_PER_LB;
  return Math.round(converted * 2) / 2;
}

export function increment(unit: Unit, isBasic: boolean): number {
  if (unit === 'lb') return isBasic ? 5 : 2.5;
  return isBasic ? 2.5 : 1;
}

/** What each set starts with, going by the last time the exercise was done. With `hold`, for a deload, it never goes up. */
export function targets(
  plan: Pick<WorkoutExercise, 'sets' | 'repsMin' | 'repsMax'>,
  exercise: Exercise,
  last: LastTime | undefined,
  unit: Unit,
  hold = false,
): { sets: Target[]; raised: boolean } {
  // What was done in another measure says nothing about this one.
  const comparable = last?.measure === exercise.measure ? last : undefined;
  const done = comparable?.done ?? [];
  const top = comparable?.repsMax ?? plan.repsMax;
  const reachedTop = !hold && !!comparable && done.length >= comparable.sets && done.every((set) => set.reps >= top);
  let raised = false;
  const sets = Array.from({ length: plan.sets }, (_, i): Target => {
    const before = done[i] ?? done.at(-1);
    if (!before) return { weight: null, reps: plan.repsMin };
    const weight = before.weight === null ? null : toUnit(before.weight, before.unit, unit);
    const more = weight === null ? 0 : hundredths(weight + increment(unit, exercise.isBasic)) / 100;
    // With the body alone there is no weight to raise, and past the most the server takes there is no raise
    // either: then the reps stay.
    if (!reachedTop || weight === null || (weight === 0 && !needsWeight(exercise)) || more > MAX_WEIGHT) {
      // A set with none like it last time takes its weight, but reps that never pass for the top.
      return { weight, reps: Math.min(plan.repsMax, Math.max(plan.repsMin, done[i]?.reps ?? plan.repsMin)) };
    }
    raised = true;
    return { weight: more, reps: plan.repsMin };
  });
  return { sets, raised };
}

/**
 * The discs that leave the least `missing` on each side and, among those, the largest ones.
 * Each size can be used any number of times.
 */
export function platesPerSide(weight: number, bar: number, plates: number[]): { plates: number[]; missing: number } {
  // Counted in steps of 0.005, so that half of a weight with two decimals is still a whole number.
  const side = Math.max(0, hundredths(weight) - hundredths(bar));
  const discs = plates
    .map((plate) => ({ plate, size: Math.round(plate * 200) }))
    .filter((disc) => disc.size > 0)
    .sort((a, b) => b.size - a.size);
  const step = discs.reduce((common, disc) => greatestDivisor(common, disc.size), 0);
  if (!step) return { plates: [], missing: side / 200 };

  const reachable = new Uint8Array(Math.floor(side / step) + 1);
  reachable[0] = 1;
  for (const { size } of discs) {
    for (let i = size / step; i < reachable.length; i++) if (reachable[i - size / step]) reachable[i] = 1;
  }

  let left = reachable.lastIndexOf(1);
  const missing = (side - left * step) / 200;
  const used: number[] = [];
  // The largest disc that leaves an amount that can be made; no larger one can come after it.
  for (const { plate, size } of discs) {
    while (left >= size / step && reachable[left - size / step]) {
      used.push(plate);
      left -= size / step;
    }
  }
  return { plates: used, missing };
}

export function parseWeight(text: string): number | null | 'invalid' {
  const written = text.trim();
  if (!written) return null;
  if (!/^(\d+([.,]\d{0,2})?|[.,]\d{1,2})$/.test(written)) return 'invalid';
  const weight = Number(written.replace(',', '.'));
  return weight <= MAX_WEIGHT ? weight : 'invalid';
}

function greatestDivisor(a: number, b: number): number {
  return b ? greatestDivisor(b, a % b) : a;
}

/** As a whole number, so that sums of decimals stay exact. */
function hundredths(value: number) {
  return Math.round(value * 100);
}
