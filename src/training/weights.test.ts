import { describe, expect, it } from 'vitest';
import type { Exercise, Unit } from '@/gym/types';
import type { LastTime } from '@/training/types';
import { increment, parseWeight, platesPerSide, targets, toUnit } from '@/training/weights';

const exercise = (change: Partial<Exercise> = {}): Exercise => ({
  id: 'x',
  name: 'X',
  muscle: 'chest',
  equipment: 'barbell',
  measure: 'reps',
  perSide: false,
  isBasic: true,
  note: '',
  custom: false,
  archived: false,
  ...change,
});

const plan = { sets: 3, repsMin: 8, repsMax: 10 };

const last = (weight: number | null, reps: number[], unit: Unit = 'lb', sets = 3): LastTime => ({
  exerciseId: 'x',
  date: '2027-01-04',
  measure: 'reps',
  sets,
  done: reps.map((r) => ({ weight, unit, reps: r })),
});

const three = <T>(value: T) => [value, value, value];

describe('units', () => {
  it('leaves a weight in its own unit untouched', () => {
    expect(toUnit(42.3, 'kg', 'kg')).toBe(42.3);
  });

  it('rounds a converted weight to 0.5', () => {
    expect(toUnit(60, 'kg', 'lb')).toBe(132.5);
    expect(toUnit(45, 'lb', 'kg')).toBe(20.5);
  });

  it('does a round trip, because it always starts from what was written down', () => {
    const written = { weight: 45, unit: 'lb' as const };
    expect(toUnit(written.weight, written.unit, 'kg')).toBe(20.5);
    expect(toUnit(written.weight, written.unit, 'lb')).toBe(45);
  });

  it('raises more on basic exercises', () => {
    expect([increment('lb', true), increment('lb', false)]).toEqual([5, 2.5]);
    expect([increment('kg', true), increment('kg', false)]).toEqual([2.5, 1]);
  });
});

describe('the targets of a set', () => {
  it('leaves the weight empty the first time, at the fewest reps', () => {
    const empty = { sets: three({ weight: null, reps: 8 }), raised: false };
    expect(targets(plan, exercise(), undefined, 'lb')).toEqual(empty);
    expect(targets(plan, exercise(), last(100, []), 'lb')).toEqual(empty);
  });

  it.each([
    [true, 105],
    [false, 102.5],
  ])('raises the weight when all sets reached the top (basic: %s)', (isBasic, weight) => {
    expect(targets(plan, exercise({ isBasic }), last(100, [10, 10, 10]), 'lb')).toEqual({
      sets: three({ weight, reps: 8 }),
      raised: true,
    });
  });

  it('repeats the last time when one set fell short', () => {
    expect(targets(plan, exercise(), last(100, [10, 10, 9]), 'lb')).toEqual({
      sets: [10, 10, 9].map((reps) => ({ weight: 100, reps })),
      raised: false,
    });
  });

  it('does not raise when one set is missing, which starts at its weight and the fewest reps', () => {
    expect(targets(plan, exercise(), last(100, [10, 10]), 'lb')).toEqual({
      sets: [{ weight: 100, reps: 10 }, { weight: 100, reps: 10 }, { weight: 100, reps: 8 }],
      raised: false,
    });
  });

  it('never takes an invented set as one that reached the top', () => {
    const range = { sets: 3, repsMin: 8, repsMax: 12 };
    const short = targets(range, exercise(), last(100, [12, 12]), 'lb');
    expect(short.sets.map((s) => s.reps)).toEqual([12, 12, 8]);
    // Noted as it stands, such as by a check: the next time does not go up.
    expect(targets(range, exercise(), last(100, [12, 12, 8]), 'lb').raised).toBe(false);
  });

  it('raises after a whole day at a fixed number of reps', () => {
    const fixed = targets({ sets: 3, repsMin: 8, repsMax: 8 }, exercise(), last(100, [8, 8, 8]), 'lb');
    expect(fixed.raised).toBe(true);
    expect(fixed.sets[0]).toEqual({ weight: 105, reps: 8 });
  });

  it('judges the sets done against those planned last time, not today', () => {
    expect(targets(plan, exercise(), last(100, [10, 10, 10], 'lb', 4), 'lb')).toEqual({
      sets: three({ weight: 100, reps: 10 }),
      raised: false,
    });
    expect(targets({ ...plan, sets: 4 }, exercise(), last(100, [10, 10, 10]), 'lb')).toEqual({
      sets: [...three({ weight: 105, reps: 8 }), { weight: 105, reps: 8 }],
      raised: true,
    });
  });

  it('judges the reps by the top of that day, not by the one of today', () => {
    // 10 of 8-12 fell short, however low the range is today.
    const short = { ...last(100, [10, 10, 10]), repsMax: 12 };
    expect(targets(plan, exercise(), short, 'lb').raised).toBe(false);
    // 12 of 12 reached it, however high the range is today.
    const full = { ...last(100, [12, 12, 12]), repsMax: 12 };
    expect(targets({ sets: 3, repsMin: 10, repsMax: 15 }, exercise(), full, 'lb')).toEqual({
      sets: three({ weight: 105, reps: 10 }),
      raised: true,
    });
  });

  it('goes by the top of today for a last time that does not say its own', () => {
    expect(targets(plan, exercise(), last(100, [10, 10, 10]), 'lb').raised).toBe(true);
  });

  it.each([
    ['lb', 2000],
    ['lb', 1996],
    ['kg', 1999],
  ] as const)('keeps a weight a raise would take past 2000 (%s %s)', (unit, weight) => {
    expect(targets(plan, exercise(), last(weight, [10, 10, 10], unit), unit)).toEqual({
      sets: three({ weight, reps: 10 }),
      raised: false,
    });
  });

  it('raises up to 2000', () => {
    expect(targets(plan, exercise(), last(1995, [10, 10, 10]), 'lb').sets[0]).toEqual({ weight: 2000, reps: 8 });
  });

  it('ignores a last time measured another way', () => {
    const empty = { sets: three({ weight: null, reps: 8 }), raised: false };
    expect(targets(plan, exercise({ measure: 'seconds' }), last(100, [10, 10, 10]), 'lb')).toEqual(empty);
  });

  it('starts each set from the same set of the last time', () => {
    const before: LastTime = {
      exerciseId: 'x',
      date: '2027-01-04',
      measure: 'reps',
      sets: 3,
      done: [
        { weight: 100, unit: 'lb', reps: 10 },
        { weight: 90, unit: 'lb', reps: 10 },
        { weight: 80, unit: 'lb', reps: 10 },
      ],
    };
    expect(targets(plan, exercise(), before, 'lb').sets.map((s) => s.weight)).toEqual([105, 95, 85]);
    expect(targets({ ...plan, sets: 2 }, exercise(), before, 'lb').sets.map((s) => s.weight)).toEqual([105, 95]);
  });

  it('converts a last time in the other unit before raising', () => {
    expect(targets(plan, exercise(), last(60, [9, 9, 9], 'kg'), 'lb').sets[0]).toEqual({ weight: 132.5, reps: 9 });
    expect(targets(plan, exercise(), last(60, [10, 10, 10], 'kg'), 'lb').sets[0]).toEqual({ weight: 137.5, reps: 8 });
  });

  it.each([null, 0])('raises nothing on bodyweight without added weight (%s)', (weight) => {
    expect(targets(plan, exercise({ equipment: 'bodyweight' }), last(weight, [10, 10, 10]), 'lb')).toEqual({
      sets: three({ weight, reps: 10 }),
      raised: false,
    });
  });

  it('raises the added weight on bodyweight', () => {
    expect(targets(plan, exercise({ equipment: 'bodyweight' }), last(10, [10, 10, 10]), 'lb')).toEqual({
      sets: three({ weight: 15, reps: 8 }),
      raised: true,
    });
  });
});

describe('the plates of each side', () => {
  const plates = [45, 35, 25, 10, 5, 2.5];

  it.each([
    [135, [45], 0],
    [140, [45, 2.5], 0],
    [225, [45, 45], 0],
    [137, [45], 1],
    [45, [], 0],
    [30, [], 0],
  ])('for %d on a bar of 45', (weight, expected, missing) => {
    expect(platesPerSide(weight, 45, plates)).toEqual({ plates: expected, missing });
  });

  it('takes the largest first in any order, with decimals', () => {
    expect(platesPerSide(27.5, 20, [1.25, 2.5])).toEqual({ plates: [2.5, 1.25], missing: 0 });
  });

  it('finds an exact combination that starting with the largest would miss', () => {
    expect(platesPerSide(125, 45, [25, 20])).toEqual({ plates: [20, 20], missing: 0 });
  });

  it('prefers the larger discs among exact combinations', () => {
    expect(platesPerSide(165, 45, plates)).toEqual({ plates: [45, 10, 5], missing: 0 });
  });

  it('leaves as little missing as possible when nothing is exact', () => {
    // 41 per side: 25 alone would leave 16.
    expect(platesPerSide(127, 45, [25, 20])).toEqual({ plates: [20, 20], missing: 1 });
  });

  it('stays exact with half a hundredth per side', () => {
    expect(platesPerSide(42.25, 20, [10, 1.125])).toEqual({ plates: [10, 1.125], missing: 0 });
    expect(platesPerSide(42.25, 20, [10, 1.25])).toEqual({ plates: [10], missing: 1.125 });
  });

  it('answers for the heaviest weight and discs without a common step', () => {
    const odd = [45.01, 35, 25, 10, 5, 2.5, 0.01];
    const result = platesPerSide(2000, 45, odd);
    expect(result.missing).toBe(0);
    expect(result.plates.reduce((sum, p) => sum + Math.round(p * 1000), 0)).toBe(977_500);
  });

  it('leaves everything missing without discs', () => {
    expect(platesPerSide(65, 45, [])).toEqual({ plates: [], missing: 10 });
  });
});

describe('a written weight', () => {
  it.each([
    ['42,5', 42.5],
    ['42.5', 42.5],
    [' 100 ', 100],
    ['0', 0],
    ['2000', 2000],
    ['1,25', 1.25],
    ['.5', 0.5],
    ['42,', 42],
    ['', null],
    ['  ', null],
    ['abc', 'invalid'],
    ['-5', 'invalid'],
    ['2001', 'invalid'],
    ['1.234', 'invalid'],
    ['1,000.5', 'invalid'],
    ['.', 'invalid'],
    ['1e3', 'invalid'],
  ])('reads %j as %j', (text, expected) => {
    expect(parseWeight(text)).toBe(expected);
  });
});

it('limits suggested reps to the current range without raising an incomplete workout',()=>{
  const previous={...last(100,[12,6]),repsMax:12};
  expect(targets(plan,exercise(),previous,'lb').sets.map(s=>s.reps)).toEqual([10,8,8]);
});
