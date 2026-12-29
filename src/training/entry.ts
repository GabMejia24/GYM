import { formatNumber } from '@/gym/labels';
import type { Exercise, Unit } from '@/gym/types';
import { written } from '@/training/setText';
import type { Target, WorkoutExercise } from '@/training/types';
import { MAX_WEIGHT, parseWeight, toUnit } from '@/training/weights';
import { needsWeight, weightFor } from '@/training/workout';

// What is in the fields of a set: what was typed, or else what it starts with.

/** The server takes no more for one exercise. */
const MAX_SETS = 20;
const MAX_REPS = 9999;

/** Typed and not yet noted; a field not touched is absent. The weight is in `unit`. */
export type Draft = { weight?: string; unit?: Unit; reps?: string };

export type Values = {
  /** As shown, in the unit chosen. */
  weight: string;
  reps: string;
  /** What a set noted now keeps: with the weight field untouched, its number and unit as they were. */
  kept: { weight: number | null; unit: Unit } | null;
};

/** Whether sets can still be noted to it. */
export const takesSets = (e: WorkoutExercise) => !e.skipped && e.done.length < Math.min(e.sets, MAX_SETS);

/** A weight typed, in the unit now shown. */
export function shown(text: string, typed: Unit, unit: Unit) {
  const value = parseWeight(text);
  return typed === unit || typeof value !== 'number' ? text : written(toUnit(value, typed, unit));
}

/**
 * The fields of set number `place` of an exercise, still to be done. A weight typed goes to every set to
 * come; repetitions only to the next one.
 */
export function valuesFor(e: WorkoutExercise, targets: Target[], unit: Unit, draft: Draft, place: number): Values {
  const target = targets[place]!;
  const reps = (place === e.done.length ? draft.reps : undefined) ?? String(target.reps);
  if (draft.weight !== undefined) return { weight: shown(draft.weight, draft.unit ?? unit, unit), reps, kept: null };
  const kept = weightFor(e, targets, place, unit);
  return { weight: kept.weight === null ? '' : written(toUnit(kept.weight, kept.unit, unit)), reps, kept };
}

export type Problem = { field: 'weight' | 'reps'; text: string };

export function readWeight(text: string, exercise: Exercise): { weight: number | null } | Problem {
  const weight = parseWeight(text);
  if (weight === 'invalid') return { field: 'weight', text: 'Ese peso no vale. Escribe un número, como 42.5.' };
  if (weight === null && needsWeight(exercise)) return { field: 'weight', text: 'Escribe el peso primero.' };
  return { weight };
}

export function readReps(text: string, measure: WorkoutExercise['measure']): { reps: number } | Problem {
  const reps = /^\d+$/.test(text.trim()) ? Number(text) : 0;
  if (reps >= 1 && reps <= MAX_REPS) return { reps };
  const what = { reps: 'las repeticiones', seconds: 'los segundos', meters: 'los metros' }[measure];
  return { field: 'reps', text: `Escribe ${what}, de 1 a ${formatNumber(MAX_REPS)}.` };
}

/** From what is shown, never below 0. */
export function stepWeight(text: string, by: number): string {
  const found = parseWeight(text);
  const from = typeof found === 'number' ? found : 0;
  return written(Math.min(MAX_WEIGHT, Math.max(0, Math.round((from + by) * 100) / 100)));
}

export function stepReps(text: string, by: number): string {
  const from = Number.parseInt(text, 10) || 0;
  return String(Math.min(MAX_REPS, Math.max(1, from + by)));
}
