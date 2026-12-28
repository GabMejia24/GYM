import { describe, expect, it } from 'vitest';
import { daysOf, newItem, sharedNotice, weekdayOf, WEEKDAYS } from '@/gym/plan';
import type { Exercise } from '@/gym/types';

const exercise = (measure: Exercise['measure']): Exercise => ({
  id: 'x',
  name: 'X',
  muscle: 'abs',
  equipment: 'bodyweight',
  measure,
  perSide: false,
  isBasic: false,
  note: '',
  custom: false,
  archived: false,
});

describe('the days of the week', () => {
  it('goes from Monday to Sunday', () => {
    expect(WEEKDAYS.map((d) => d.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(WEEKDAYS.map((d) => d.short).join('')).toBe('LMXJVSD');
    expect(WEEKDAYS[2]!.name).toBe('Miércoles');
  });

  it('takes the weekday from the local date', () => {
    expect(weekdayOf(new Date(2027, 0, 3))).toBe(7);
    expect(weekdayOf(new Date(2027, 0, 4))).toBe(1);
  });

  it('lists the days of a session', () => {
    expect(daysOf({ 4: 'push', 1: 'push', 2: 'legs' }, 'push')).toEqual([1, 4]);
    expect(daysOf({}, 'push')).toEqual([]);
  });

  it('says which other days share a session', () => {
    expect(sharedNotice({ 1: 'a', 4: 'a' }, 'a', 1)).toBe('También la usas el jueves.');
    expect(sharedNotice({ 1: 'a', 4: 'a', 6: 'a' }, 'a', 6)).toBe('También la usas el lunes y el jueves.');
    expect(sharedNotice({ 1: 'a', 4: 'a' }, 'a')).toBe('La usas el lunes y el jueves.');
    expect(sharedNotice({ 1: 'a' }, 'a', 1)).toBe('');
    expect(sharedNotice({ 1: 'a' }, 'a')).toBe('');
  });
});

describe('a new item', () => {
  it.each([
    ['reps', 8, 12],
    ['seconds', 30, 60],
    ['meters', 20, 40],
  ] as const)('in %s has 3 sets of %i to %i and the usual rest', (measure, repsMin, repsMax) => {
    expect(newItem(exercise(measure))).toMatchObject({ exerciseId: 'x', sets: 3, repsMin, repsMax, restSeconds: null });
  });

  it('gets its own id', () => {
    expect(newItem(exercise('reps')).id).not.toBe(newItem(exercise('reps')).id);
  });
});
