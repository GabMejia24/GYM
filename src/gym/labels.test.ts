import { describe, expect, it } from 'vitest';
import { describeItem, formatRest, searchExercises } from '@/gym/labels';
import type { Exercise, Muscle } from '@/gym/types';

const exercise = (name: string, muscle: Muscle, archived = false): Exercise => ({
  id: name,
  name,
  muscle,
  equipment: 'barbell',
  measure: 'reps',
  perSide: false,
  isBasic: false,
  note: '',
  custom: false,
  archived,
});

const list = [
  exercise('Press de banca', 'chest'),
  exercise('Curl martillo', 'biceps'),
  exercise('Curl con barra', 'biceps'),
  exercise('Curl antiguo', 'biceps', true),
  exercise('Ábdominal', 'abs'),
];
const names = (found: Exercise[]) => found.map((e) => e.name);

describe('searching exercises', () => {
  it('finds by muscle without accents, only active ones', () => {
    expect(names(searchExercises(list, 'biceps'))).toEqual(['Curl con barra', 'Curl martillo']);
  });

  it('takes each word, in any order and whatever the case', () => {
    expect(searchExercises(list, '  PRESS   banca ')).toHaveLength(1);
    expect(searchExercises(list, 'banca press')).toHaveLength(1);
    expect(searchExercises(list, 'press curl')).toEqual([]);
  });

  it('lists all the active ones in Spanish order', () => {
    expect(names(searchExercises(list, ''))).toEqual(['Ábdominal', 'Curl con barra', 'Curl martillo', 'Press de banca']);
  });
});

describe('formatRest', () => {
  it.each([
    [90, '1:30'],
    [60, '1:00'],
    [45, '45 s'],
    [600, '10:00'],
    [0, 'Sin descanso'],
  ])('writes %i as %s', (seconds, text) => expect(formatRest(seconds)).toBe(text));
});

describe('describeItem', () => {
  it('groups the thousands of a long one', () => {
    const run = { sets: 1, repsMin: 1500, repsMax: 2000 };
    expect(describeItem(run, { measure: 'meters', perSide: false })).toContain('de 1,500 a 2,000');
  });

  const reps = { measure: 'reps', perSide: false } as const;
  it.each([
    [{ sets: 3, repsMin: 8, repsMax: 12 }, reps, '3 series de 8 a 12'],
    [{ sets: 1, repsMin: 5, repsMax: 5 }, reps, '1 serie de 5'],
    [{ sets: 2, repsMin: 8, repsMax: 8 }, { measure: 'reps', perSide: true }, '2 series de 8 por lado'],
    [{ sets: 3, repsMin: 30, repsMax: 60 }, { measure: 'seconds', perSide: false }, '3 series de 30 a 60 s'],
    [{ sets: 3, repsMin: 30, repsMax: 40 }, { measure: 'meters', perSide: false }, '3 series de 30 a 40 m'],
    [{ sets: 2, repsMin: 20, repsMax: 30 }, { measure: 'seconds', perSide: true }, '2 series de 20 a 30 s por lado'],
  ] as const)('writes %j', (item, exercise, text) => expect(describeItem(item, exercise)).toBe(text));
});
