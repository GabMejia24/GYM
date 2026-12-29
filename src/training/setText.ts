import { formatNumber } from '@/gym/labels';
import type { Exercise, Measure, Unit } from '@/gym/types';
import type { DoneSet } from '@/training/types';
import { parseWeight, toUnit } from '@/training/weights';
import { needsWeight } from '@/training/workout';

// How sets and exercises are said on the training screen.

/** A number as it goes in a field: nothing between the thousands, which typed back would be a decimal. */
export const written = (value: number) => String(value);

/** A number that may still be the text of a field, as it is shown. */
const said = (text: string) => {
  const value = parseWeight(text);
  return typeof value === 'number' ? formatNumber(value) : text;
};

export const MEASURE_NAME: Record<Measure, string> = { reps: 'repeticiones', seconds: 'segundos', meters: 'metros' };

/** "8", "30 segundos". */
const amount = (reps: number | string, measure: Measure) => {
  const count = typeof reps === 'number' ? formatNumber(reps) : reps;
  return measure === 'reps' ? count : `${count} ${MEASURE_NAME[measure]}`;
};

/** With the body alone, no weight is nothing to say. */
const bare = (weight: string, exercise: Exercise) => !weight || (weight === '0' && !needsWeight(exercise));

/** "100 lb × 10", "30 segundos". */
export function setText(weight: string, reps: string, exercise: Exercise, unit: Unit, measure: Measure) {
  // Repetitions go up to 9999, and a distance in metres gets there.
  const count = /^\d+$/.test(reps) ? Number(reps) : reps;
  if (bare(weight, exercise)) return `${amount(count, measure)}${measure === 'reps' ? ` ${MEASURE_NAME.reps}` : ''}`;
  return `${said(weight)} ${unit} × ${amount(count, measure)}`;
}

/** "100 lb × 10, 9, 8", with each weight said once while it stays the same. */
export function lastText(
  done: Pick<DoneSet, 'weight' | 'unit' | 'reps'>[],
  exercise: Exercise,
  unit: Unit,
): string {
  const groups: { weight: string; counts: string[] }[] = [];
  for (const set of done) {
    const value = set.weight === null ? '' : written(toUnit(set.weight, set.unit, unit));
    const weight = bare(value, exercise) ? '' : `${said(value)} ${unit}`;
    const group = groups.at(-1);
    if (group?.weight === weight) group.counts.push(amount(set.reps, exercise.measure));
    else groups.push({ weight, counts: [amount(set.reps, exercise.measure)] });
  }
  return groups.map((g) => `${g.weight ? `${g.weight} × ` : ''}${g.counts.join(', ')}`).join(' · ');
}

/** What the strip says of an exercise. `finished`: checked off, or with every planned set done. */
export function stripLabel(name: string, done: number, planned: number, finished: boolean, skipped: boolean) {
  if (skipped) return done ? `${name}, ${done} ${done === 1 ? 'serie' : 'series'}, saltado` : `${name}, saltado`;
  if (finished && done < planned) return `${name}, hecho`;
  return `${name}, ${done} de ${planned} series`;
}
