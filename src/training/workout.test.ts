import { describe, expect, it } from 'vitest';
import type { Exercise, Session, SessionItem, Week } from '@/gym/types';
import type { DoneSet, Workout, WorkoutExercise } from '@/training/types';
import {
  addExercise,
  addSet,
  changeSet,
  finish,
  needsWeight,
  nextExercise,
  removeSet,
  skipExercise,
  startWorkout,
  swapExercise,
  mergeWorkout,
  copyWorkout,
  lastNoted,
  exerciseUpNext,
  weightFor,
  checkExercise,
  uncheckExercise,
  isDone,
  isPast,
} from '@/training/workout';
import { targets } from '@/training/weights';

const exercise = (id: string, change: Partial<Exercise> = {}): Exercise => ({
  id,
  name: id,
  muscle: 'chest',
  equipment: 'barbell',
  measure: 'reps',
  perSide: false,
  isBasic: false,
  note: '',
  custom: false,
  archived: false,
  ...change,
});

const item = (exerciseId: string, change: Partial<SessionItem> = {}): SessionItem => ({
  id: `item-${exerciseId}`,
  exerciseId,
  sets: 3,
  repsMin: 6,
  repsMax: 9,
  restSeconds: null,
  ...change,
});

const session = (id: string, items: SessionItem[], optional = false): Session => ({
  id,
  revision: 1,
  name: `Session ${id}`,
  optional,
  items,
});

const exercises = [exercise('press'), exercise('row', { perSide: true }), exercise('curl')];
const push = session('push', [item('press', { restSeconds: 150 }), item('row'), item('curl')]);
const sessions = [push, session('legs', []), session('extra', [], true)];
const week: Week = { 1: 'push', 2: 'legs', 4: 'push', 7: 'extra' };
const now = new Date(2027, 0, 4, 23, 30);

const start = () => startWorkout(push, exercises, week, sessions, 90, now);

const set = (id: string, change: Partial<DoneSet> = {}): DoneSet => ({
  id,
  weight: 50,
  unit: 'lb',
  reps: 8,
  rir: null,
  doneAt: now.toISOString(),
  ...change,
});

const at = (w: Workout, i: number) => w.exercises[i]!;
const done = (w: Workout, i: number, count: number) =>
  Array.from({ length: count }, (_, n) => set(`${i}-${n}`)).reduce((next, s) => addSet(next, at(w, i).id, s), w);

describe('starting a workout', () => {
  it('copies the plan, with the usual rest resolved', () => {
    const w = start();
    expect(w).toMatchObject({
      sessionId: 'push',
      sessionName: 'Session push',
      date: '2027-01-04',
      startedAt: now.toISOString(),
      finishedAt: null,
      discarded: false,
      feeling: null,
      note: '',
    });
    expect(w.exercises.map((e) => [e.exerciseId, e.restSeconds, e.perSide])).toEqual([
      ['press', 150, false],
      ['row', 90, true],
      ['curl', 90, false],
    ]);
    const untouched = { skipped: false, note: '', done: [] };
    expect(at(w, 0)).toMatchObject({ measure: 'reps', sets: 3, repsMin: 6, repsMax: 9, ...untouched });
    expect(new Set([w.id, ...w.exercises.map((e) => e.id)]).size).toBe(4);
  });

  it('keeps its own plan when the routine changes later', () => {
    const routine = session('push', [item('press')]);
    const w = startWorkout(routine, exercises, week, sessions, 90, now);
    routine.items[0]!.sets = 5;
    routine.items.push(item('row'));
    routine.name = 'Other';
    expect(w.exercises.map((e) => e.sets)).toEqual([3]);
    expect(w.sessionName).toBe('Session push');
  });

  it('plans the week one session per planned day, repeats included and optional ones left out', () => {
    expect(start().weekPlan).toEqual(['push', 'legs', 'push']);
  });
});

describe('the sets', () => {
  it('counts the same set once', () => {
    const w = start();
    const once = addSet(w, at(w, 0).id, set('a'));
    const twice = addSet(once, at(w, 0).id, set('a', { reps: 3 }));
    expect(at(twice, 0).done).toEqual([set('a')]);
    expect(at(w, 0).done).toEqual([]);
  });

  it('changes and removes one set', () => {
    const w = done(start(), 0, 2);
    const changed = changeSet(w, '0-1', { weight: 55, reps: 7, rir: 2 });
    expect(at(changed, 0).done).toEqual([set('0-0'), set('0-1', { weight: 55, reps: 7, rir: 2 })]);
    expect(at(removeSet(changed, '0-0'), 0).done.map((s) => s.id)).toEqual(['0-1']);
    expect(at(w, 0).done).toEqual([set('0-0'), set('0-1')]);
  });
});

describe('changing the exercises of the day', () => {
  it('replaces in place an exercise with no sets done', () => {
    const w = start();
    const swapped = swapExercise(w, at(w, 0).id, exercise('dips', { perSide: true }));
    expect(swapped.exercises.map((e) => e.exerciseId)).toEqual(['dips', 'row', 'curl']);
    expect(at(swapped, 0)).toMatchObject({ perSide: true, sets: 3, repsMin: 6, repsMax: 9, restSeconds: 150, done: [] });
    expect(at(swapped, 0).id).not.toBe(at(w, 0).id);
  });

  it('leaves the old one skipped with its plan, and gives the remaining sets to the new exercise', () => {
    const w = done(start(), 0, 2);
    const swapped = swapExercise(w, at(w, 0).id, exercise('dips'));
    expect(swapped.exercises.map((e) => e.exerciseId)).toEqual(['press', 'dips', 'row', 'curl']);
    expect(at(swapped, 0)).toMatchObject({ id: at(w, 0).id, sets: 3, skipped: true });
    expect(at(swapped, 0).done).toHaveLength(2);
    expect(at(swapped, 1)).toMatchObject({ sets: 1, skipped: false, done: [] });
    expect(nextExercise(swapped, at(swapped, 3).id)).toBe(at(swapped, 1).id);
  });

  it('does not count a swapped exercise as complete the next time', () => {
    const w = start();
    const top = addSet(w, at(w, 0).id, set('a', { reps: 9 }));
    const old = at(swapExercise(top, at(w, 0).id, exercise('dips')), 0);
    const before = { exerciseId: old.exerciseId, date: top.date, measure: old.measure, sets: old.sets, done: old.done };
    expect(targets(old, exercises[0]!, before, 'lb')).toMatchObject({ raised: false });
  });

  it('gives the new exercise at least one set', () => {
    const w = done(start(), 0, 3);
    expect(at(swapExercise(w, at(w, 0).id, exercise('dips')), 1).sets).toBe(1);
  });

  it('takes the usual range of another measure', () => {
    const w = start();
    const swapped = swapExercise(w, at(w, 0).id, exercise('plank', { measure: 'seconds' }));
    expect(at(swapped, 0)).toMatchObject({ measure: 'seconds', repsMin: 30, repsMax: 60 });
  });

  it('adds an exercise at the end, even a repeated one', () => {
    const w = start();
    const added = addExercise(w, exercise('press'), 75);
    expect(added.exercises).toHaveLength(4);
    const usual = { sets: 3, repsMin: 8, repsMax: 12 };
    expect(at(added, 3)).toMatchObject({ exerciseId: 'press', ...usual, restSeconds: 75, done: [] });
    expect(at(added, 3).id).not.toBe(at(added, 0).id);
  });

  it('skips an exercise and takes it back', () => {
    const w = start();
    const skipped = skipExercise(w, at(w, 1).id, true);
    expect(skipped.exercises.map((e) => e.skipped)).toEqual([false, true, false]);
    expect(at(skipExercise(skipped, at(w, 1).id, false), 1).skipped).toBe(false);
  });
});

describe('the next exercise', () => {
  it('goes round to the first unfinished one', () => {
    const w = start();
    expect(nextExercise(w, at(w, 0).id)).toBe(at(w, 1).id);
    expect(nextExercise(w, at(w, 2).id)).toBe(at(w, 0).id);
    expect(nextExercise(done(w, 0, 3), at(w, 2).id)).toBe(at(w, 1).id);
  });

  it('passes over the skipped ones', () => {
    const w = start();
    expect(nextExercise(skipExercise(w, at(w, 1).id, true), at(w, 0).id)).toBe(at(w, 2).id);
  });

  it('stays on the current one when it is the only one left, and ends when none is', () => {
    const w = start();
    const one = skipExercise(done(w, 0, 3), at(w, 1).id, true);
    expect(nextExercise(one, at(w, 2).id)).toBe(at(w, 2).id);
    expect(nextExercise(done(one, 2, 3), at(w, 2).id)).toBeNull();
  });
});

describe('the end of a workout', () => {
  it('writes down when it finished', () => {
    const w = start();
    const later = new Date(2027, 0, 5, 0, 40);
    expect(finish(w, later)).toMatchObject({ date: '2027-01-04', finishedAt: later.toISOString() });
    expect(w.finishedAt).toBeNull();
  });
});

describe('the weight of an exercise', () => {
  it('is needed unless it is done with the body', () => {
    expect(needsWeight(exercise('a', { equipment: 'bodyweight' }))).toBe(false);
    for (const equipment of ['barbell', 'dumbbell', 'machine'] as const) {
      expect(needsWeight(exercise('a', { equipment }))).toBe(true);
    }
  });
});

describe('mergeWorkout', () => {
  const at = (minute: number): DoneSet => ({
    id: `s${minute}`,
    weight: 50,
    unit: 'kg',
    reps: 10,
    rir: null,
    doneAt: `2027-01-11T10:${String(minute).padStart(2, '0')}:00.000Z`,
  });
  const exercise = (id: string, done: DoneSet[], extra: Partial<WorkoutExercise> = {}): WorkoutExercise => ({
    id,
    exerciseId: 'e1',
    checkedAt: null,
    measure: 'reps',
    perSide: false,
    sets: 3,
    repsMin: 8,
    repsMax: 10,
    restSeconds: 90,
    skipped: false,
    note: '',
    done,
    ...extra,
  });
  const of = (exercises: WorkoutExercise[], extra: Partial<Workout> = {}): Workout => ({
    id: 'w1',
    sessionId: null,
    sessionName: 'Test session',
    date: '2027-01-11',
    startedAt: '2027-01-11T10:00:00.000Z',
    finishedAt: null,
    discarded: false,
    weekPlan: [],
    feeling: null,
    note: '',
    exercises,
    ...extra,
  });
  const ids = (w: Workout) => w.exercises.map((e) => [e.id, e.done.map((s) => s.id)]);

  it('is the server copy plus the sets and exercises only the phone has', () => {
    const server = of([exercise('a', [at(1), at(3)], { skipped: true })], { note: 'server' });
    const local = of([exercise('a', [at(1), at(2)]), exercise('b', [at(4)])], { note: 'local' });
    const merged = mergeWorkout(server, local);
    expect(ids(merged)).toEqual([
      ['a', ['s1', 's2', 's3']],
      ['b', ['s4']],
    ]);
    // The server's copy skipped it; this phone's did not, and that is what stays.
    expect(merged.exercises[0]!.skipped).toBe(false);
  });

  it('brings back what was removed on one side rather than lose a set', () => {
    const server = of([exercise('a', [at(1)])]);
    const local = of([exercise('a', []), exercise('b', [])]);
    expect(ids(mergeWorkout(server, local))).toEqual([
      ['a', ['s1']],
      ['b', []],
    ]);
  });

  it('never has a set twice, wherever the server has it', () => {
    const server = of([exercise('a', [at(1)])]);
    const local = of([exercise('b', [at(1), at(2)])]);
    expect(ids(mergeWorkout(server, local))).toEqual([
      ['a', ['s1']],
      ['b', ['s2']],
    ]);
  });

  it('keeps a finish made only here, but the server one when it has one', () => {
    const open = of([]);
    const here = of([], { finishedAt: '2027-01-11T11:00:00.000Z' });
    const there = of([], { finishedAt: '2027-01-11T12:00:00.000Z' });
    expect(mergeWorkout(open, here).finishedAt).toBe('2027-01-11T11:00:00.000Z');
    expect(mergeWorkout(there, here).finishedAt).toBe('2027-01-11T12:00:00.000Z');
    expect(mergeWorkout(there, open).finishedAt).toBe('2027-01-11T12:00:00.000Z');
  });

  it('prefers what was written here, unless nothing was', () => {
    const server = of([exercise('a', [], { note: 'theirs' })], { note: 'theirs', feeling: 'good' });
    const written = of([exercise('a', [], { note: 'mine' })], { note: 'mine', feeling: 'low' });
    expect(mergeWorkout(server, written)).toMatchObject({ note: 'mine', feeling: 'low', exercises: [{ note: 'mine' }] });
    const blank = of([exercise('a', [])]);
    expect(mergeWorkout(server, blank)).toMatchObject({ note: 'theirs', feeling: 'good', exercises: [{ note: 'theirs' }] });
  });

  it('does not carry over a discard made only here', () => {
    expect(mergeWorkout(of([]), of([], { discarded: true })).discarded).toBe(false);
  });

  it('changes neither of the two', () => {
    const server = of([exercise('a', [at(1)])]);
    const local = of([exercise('a', [at(2)])]);
    const before = JSON.stringify([server, local]);
    mergeWorkout(server, local);
    expect(JSON.stringify([server, local])).toBe(before);
  });
});

describe('copyWorkout', () => {
  it('is the same training under new ids', () => {
    const w = start();
    const source = addSet(addSet(w, at(w, 0).id, set('a')), at(w, 0).id, set('b'));
    const copy = copyWorkout(source);
    const ids = (x: Workout) => [x.id, ...x.exercises.flatMap((e) => [e.id, ...e.done.map((s) => s.id)])];
    expect(ids(copy).filter((id) => ids(source).includes(id))).toEqual([]);
    expect(new Set(ids(copy)).size).toBe(ids(source).length);
    const bare = (x: Workout) => ({
      ...x,
      id: '',
      exercises: x.exercises.map((e) => ({ ...e, id: '', done: e.done.map((s) => ({ ...s, id: '' })) })),
    });
    expect(bare(copy)).toEqual(bare(source));
  });
});

describe('checking an exercise off', () => {
  const targetsOf = (weight: number | null) => Array.from({ length: 3 }, () => ({ weight, reps: 6 }));

  it('stamps it and adds the sets still missing, leaving the done ones as they are', () => {
    let w = start();
    const id = at(w, 0).id;
    const done = set('mine', { weight: 70, reps: 9, rir: 2, doneAt: '2027-01-04T09:00:00.000Z' });
    w = addSet(w, id, done);
    const checked = checkExercise(w, id, targetsOf(55), 'kg', now);
    expect(at(checked, 0).checkedAt).toBe(now.toISOString());
    expect(at(checked, 0).done[0]).toEqual(done);
    expect(at(checked, 0).done.slice(1)).toMatchObject([
      // The weight of the set done, not the target's.
      { weight: 70, unit: 'lb', reps: 6, rir: null, doneAt: now.toISOString() },
      { weight: 70, unit: 'lb', reps: 6, rir: null, doneAt: now.toISOString() },
    ]);
    expect(new Set(at(checked, 0).done.map((s) => s.id)).size).toBe(3);
    expect(at(w, 0).done).toHaveLength(1);
  });

  it('only stamps it when there are no targets to go by', () => {
    const w = start();
    const checked = checkExercise(w, at(w, 0).id, [], 'lb', now);
    expect(at(checked, 0)).toMatchObject({ checkedAt: now.toISOString(), done: [] });
  });

  it('does nothing to one already done', () => {
    let w = start();
    const id = at(w, 0).id;
    w = checkExercise(w, id, targetsOf(55), 'lb', now);
    expect(checkExercise(w, id, targetsOf(60), 'lb', new Date())).toBe(w);
  });

  it('is undone by removing the stamp and only the sets of that instant, however it is written', () => {
    let w = start();
    const id = at(w, 0).id;
    w = addSet(w, id, set('mine', { doneAt: '2027-01-04T09:00:00.000Z' }));
    w = checkExercise(w, id, targetsOf(55), 'lb', now);
    // As read back from the server.
    const read = now.toISOString().replace('.000Z', '+00:00');
    const rewrite = (instant: string) => (instant === now.toISOString() ? read : instant);
    const theirs = {
      ...w,
      exercises: w.exercises.map((e) =>
        e.id === id ? { ...e, checkedAt: read, done: e.done.map((s) => ({ ...s, doneAt: rewrite(s.doneAt) })) } : e,
      ),
    };
    const undone = uncheckExercise(theirs, id);
    expect(at(undone, 0).checkedAt).toBeNull();
    expect(at(undone, 0).done.map((s) => s.id)).toEqual(['mine']);
    expect(uncheckExercise(undone, id)).toBe(undone);
  });

  it('makes it done, as every planned set does', () => {
    let w = start();
    const id = at(w, 0).id;
    expect(isDone(at(w, 0))).toBe(false);
    expect(isDone(at(checkExercise(w, id, [], 'lb', now), 0))).toBe(true);
    for (const n of ['a', 'b', 'c']) w = addSet(w, id, set(n));
    expect(isDone(at(w, 0))).toBe(true);
  });

  it('is passed over when looking for the next one', () => {
    let w = start();
    w = checkExercise(w, at(w, 1).id, [], 'lb', now);
    expect(nextExercise(w, at(w, 0).id)).toBe(at(w, 2).id);
  });
});

describe('what was last noted', () => {
  it('is the latest set or check, by instant', () => {
    let w = start();
    expect(lastNoted(w)).toBeNull();
    w = addSet(w, at(w, 1).id, set('a', { doneAt: '2027-01-04T10:00:00+00:00' }));
    w = addSet(w, at(w, 0).id, set('b', { doneAt: '2027-01-04T09:00:00.000Z' }));
    expect(lastNoted(w)).toEqual({ at: '2027-01-04T10:00:00+00:00', exerciseId: at(w, 1).id, bySet: true });
    w = checkExercise(w, at(w, 2).id, [], 'lb', new Date('2027-01-04T11:00:00Z'));
    expect(lastNoted(w)).toEqual({ at: '2027-01-04T11:00:00.000Z', exerciseId: at(w, 2).id, bySet: false });
  });
});

describe('merging what was checked and corrected', () => {
  const base = () => {
    let w = start();
    w = addSet(w, at(w, 0).id, set('s', { weight: 50, reps: 8 }));
    return w;
  };
  const change = (w: Workout, by: Partial<WorkoutExercise>): Workout => ({
    ...w,
    exercises: w.exercises.map((e, i) => (i ? e : ({ ...e, ...by } as WorkoutExercise))),
  });

  it('keeps the check of the server, or else the one made here', () => {
    const w = base();
    const there = change(w, { checkedAt: '2027-01-04T10:00:00+00:00' });
    const here = change(w, { checkedAt: '2027-01-04T11:00:00.000Z' });
    expect(at(mergeWorkout(there, here), 0).checkedAt).toBe('2027-01-04T10:00:00+00:00');
    expect(at(mergeWorkout(w, here), 0).checkedAt).toBe('2027-01-04T11:00:00.000Z');
    expect(at(mergeWorkout(w, w), 0).checkedAt).toBeNull();
  });

  it('keeps a correction made here while the other phone went on', () => {
    const w = base();
    const there = addSet(w, at(w, 0).id, set('later', { doneAt: '2027-01-04T23:50:00.000Z' }));
    const here = change(changeSet(w, 's', { weight: 22.5, unit: 'kg', reps: 7, rir: 1 }), { skipped: true });
    const merged = mergeWorkout(there, here);
    expect(at(merged, 0).skipped).toBe(true);
    expect(at(merged, 0).done).toMatchObject([
      { id: 's', weight: 22.5, unit: 'kg', reps: 7, rir: 1 },
      { id: 'later', weight: 50 },
    ]);
  });
});

describe('the weight in use', () => {
  const target = { weight: 100, reps: 8 };
  const three = [target, target, target];
  const climbing = [100, 110, 120].map((weight) => ({ weight, reps: 8 }));
  /** The first exercise with these sets done, one a minute. */
  const noted = (...sets: Partial<DoneSet>[]) =>
    sets.reduce<Workout>((w, change, i) => {
      const doneAt = new Date(now.getTime() + i * 60_000).toISOString();
      return addSet(w, at(w, 0).id, set(`n${i}`, { doneAt, ...change }));
    }, start());
  const weights = (sets: { weight: number | null }[], targets: { weight: number | null; reps: number }[], place: number) =>
    weightFor(at(noted(...sets.map((s) => ({ weight: s.weight }))), 0), targets, place, 'lb').weight;

  it('is the target, or that of the latest set as written once one is not as planned', () => {
    let w = start();
    expect(weightFor(at(w, 0), three, 0, 'lb')).toEqual({ weight: 100, unit: 'lb' });
    w = addSet(w, at(w, 0).id, set('b', { weight: 40, unit: 'kg', doneAt: '2027-01-04T10:00:00+00:00' }));
    w = addSet(w, at(w, 0).id, set('a', { weight: 90, doneAt: '2027-01-04T09:00:00.000Z' }));
    expect(weightFor(at(w, 0), three, 2, 'lb')).toEqual({ weight: 40, unit: 'kg' });
  });

  it('is each set its own target while all go as planned', () => {
    expect(weights([], climbing, 0)).toBe(100);
    expect(weights([{ weight: 100 }], climbing, 1)).toBe(110);
    expect(weights([{ weight: 100 }, { weight: 110 }], climbing, 2)).toBe(120);
  });

  it('is that of the latest set once one differs, even if the latest is as planned', () => {
    expect(weights([{ weight: 105 }], climbing, 1)).toBe(105);
    expect(weights([{ weight: 105 }], climbing, 2)).toBe(105);
    expect(weights([{ weight: 110 }, { weight: 110 }], climbing, 2)).toBe(110);
  });

  it('compares in one unit', () => {
    const w = noted({ weight: 40, unit: 'kg' });
    const targets = [88, 100].map((weight) => ({ weight, reps: 8 }));
    expect(weightFor(at(w, 0), targets, 1, 'lb')).toEqual({ weight: 100, unit: 'lb' });
  });

  it('takes a set in another unit as planned when it is as near as converting leaves it', () => {
    const climbingKg = [48, 52.5].map((weight) => ({ weight, reps: 8 }));
    const next = (weight: number, unit: 'lb' | 'kg', targets: typeof climbingKg, shownIn: 'lb' | 'kg') =>
      weightFor(at(noted({ weight, unit }), 0), targets, 1, shownIn).weight;
    // 105 lb is 47.5 kg.
    expect(next(105, 'lb', climbingKg, 'kg')).toBe(52.5);
    expect(next(103, 'lb', climbingKg, 'kg')).toBe(103);
    // 45.5 kg is 100.5 lb.
    expect(next(45.5, 'kg', climbing.map((t) => ({ ...t, weight: t.weight + 1.5 })), 'lb')).toBe(111.5);
    // In the same unit, only the very weight.
    expect(next(48.5, 'kg', climbingKg, 'kg')).toBe(48.5);
  });

  it('is copied the first time, with no known weight', () => {
    const unknown = three.map((t) => ({ ...t, weight: null }));
    expect(weights([{ weight: 95 }], unknown, 2)).toBe(95);
    expect(weights([{ weight: null }], unknown, 1)).toBeNull();
  });

  it('is what a check notes for the sets still missing', () => {
    const planned = noted({ weight: 100, reps: 12 });
    const checkedAt = (w: Workout) =>
      at(checkExercise(w, at(w, 0).id, climbing, 'lb', now), 0).done.map((s) => s.weight);
    expect(checkedAt(planned)).toEqual([100, 110, 120]);
    expect(checkedAt(noted({ weight: 90 }))).toEqual([90, 90, 90]);
    expect(checkedAt(start())).toEqual([100, 110, 120]);
  });
});

describe('correcting a set made by a check', () => {
  const checked = () => {
    const w = start();
    return checkExercise(w, at(w, 0).id, Array.from({ length: 3 }, () => ({ weight: 50, reps: 6 })), 'lb', now);
  };

  it('makes it the user\'s own, so unchecking leaves it', () => {
    let w = checked();
    const corrected = at(w, 0).done[1]!.id;
    w = changeSet(w, corrected, { reps: 5 });
    expect(Date.parse(at(w, 0).done[1]!.doneAt)).toBe(now.getTime() + 1);
    // A second correction leaves the instant where it is.
    w = changeSet(w, corrected, { reps: 4 });
    expect(Date.parse(at(w, 0).done[1]!.doneAt)).toBe(now.getTime() + 1);
    w = uncheckExercise(w, at(w, 0).id);
    expect(at(w, 0).done.map((s) => [s.id, s.reps])).toEqual([[corrected, 4]]);
    expect(w.discarded).toBe(false);
  });

  it('stays the user\'s own when merged with the copy from before', () => {
    const before = checked();
    const here = changeSet(before, at(before, 0).done[1]!.id, { reps: 5 });
    const merged = uncheckExercise(mergeWorkout(before, here), at(before, 0).id);
    expect(at(merged, 0).done.map((s) => s.reps)).toEqual([5]);
  });
});

describe('unchecking that leaves nothing noted', () => {
  const checkedOnly = () => {
    const w = start();
    return checkExercise(w, at(w, 0).id, [], 'lb', now);
  };

  it('discards the workout', () => {
    const w = checkedOnly();
    expect(uncheckExercise(w, at(w, 0).id).discarded).toBe(true);
  });

  it.each<[string, (w: Workout) => Workout]>([
    ['another check', (w) => checkExercise(w, at(w, 1).id, [], 'lb', now)],
    ['a set', (w) => addSet(w, at(w, 1).id, set('a'))],
    ['a note', (w) => ({ ...w, note: 'x' })],
    ['a feeling', (w) => ({ ...w, feeling: 'good' })],
    ['a note on an exercise', (w) => ({ ...w, exercises: w.exercises.map((e) => ({ ...e, note: 'x' })) })],
  ])('keeps it with %s', (_, noted) => {
    const w = noted(checkedOnly());
    expect(uncheckExercise(w, at(w, 0).id).discarded).toBe(false);
  });
});

describe('the exercise up next', () => {
  it('is the one under way, and else the next one to do', () => {
    let w = start();
    expect(exerciseUpNext(w)).toBe(at(w, 0).id);
    w = addSet(w, at(w, 1).id, set('a'));
    expect(exerciseUpNext(w)).toBe(at(w, 1).id);
    expect(exerciseUpNext(skipExercise(w, at(w, 1).id, true))).toBe(at(w, 2).id);
    w = checkExercise(w, at(w, 1).id, [], 'lb', new Date(now.getTime() + 1000));
    expect(exerciseUpNext(w)).toBe(at(w, 2).id);
  });
});

describe('a change that changes nothing', () => {
  it('answers the same workout', () => {
    let w = start();
    const id = at(w, 0).id;
    w = addSet(w, id, set('a'));
    for (const same of [
      addSet(w, 'gone', set('b')),
      addSet(w, id, set('a')),
      changeSet(w, 'gone', { reps: 1 }),
      changeSet(w, 'a', { reps: 8, weight: 50 }),
      removeSet(w, 'gone'),
      skipExercise(w, 'gone', true),
      skipExercise(w, id, false),
      swapExercise(w, 'gone', exercises[1]!),
      swapExercise(w, id, exercises[0]!),
      checkExercise(w, 'gone', [], 'lb', now),
      uncheckExercise(w, id),
    ]) {
      expect(same).toBe(w);
    }
  });
});

describe('merging two copies both checked', () => {
  const targets = Array.from({ length: 3 }, () => ({ weight: 50, reps: 6 }));

  it('does not double the sets, and keeps those done for real here', () => {
    let base = start();
    const id = at(base, 0).id;
    base = addSet(base, id, set('shared', { doneAt: '2027-01-04T09:00:00.000Z' }));
    const there = checkExercise(base, id, targets, 'lb', new Date('2027-01-04T10:00:00Z'));
    const mine = addSet(base, id, set('mine', { doneAt: '2027-01-04T09:30:00.000Z' }));
    const here = checkExercise(mine, id, targets, 'lb', new Date('2027-01-04T11:00:00Z'));
    const ids = at(mergeWorkout(there, here), 0).done.map((s) => s.id);
    // Three planned: the two done for real and one of the check.
    expect(ids).toEqual(['shared', 'mine', at(there, 0).done[1]!.id]);
  });
});

describe('merging what a check noted', () => {
  const targets = Array.from({ length: 3 }, () => ({ weight: 50, reps: 6 }));
  const early = new Date('2027-01-04T10:00:00Z');
  const late = new Date('2027-01-04T11:00:00Z');
  const real = (w: Workout, ...ids: string[]) =>
    ids.reduce((next, id, i) => addSet(next, at(next, 0).id, set(id, { doneAt: `2027-01-04T09:0${i}:00.000Z` })), w);
  const check = (w: Workout, when: Date, by = targets) => checkExercise(w, at(w, 0).id, by, 'lb', when);
  const sets = (w: Workout) => at(w, 0).done;

  it('keeps those of the check made here when the server\'s noted none', () => {
    const base = start();
    const merged = mergeWorkout(check(base, early, []), check(base, late));
    expect(sets(merged)).toHaveLength(3);
    // The mark kept is the server's, and unchecking still takes them back.
    expect(sets(uncheckExercise(merged, at(merged, 0).id))).toHaveLength(0);
  });

  it('adds only what is still missing to the sets done for real', () => {
    const base = start();
    const there = check(base, early);
    const merged = mergeWorkout(there, check(real(base, 'r1', 'r2'), late));
    expect(sets(merged).map((s) => s.id)).toEqual(['r1', 'r2', sets(there)[0]!.id]);
  });

  it('counts a corrected set of the check as done for real', () => {
    const there = check(start(), early);
    const corrected = sets(there)[1]!.id;
    const merged = mergeWorkout(there, changeSet(there, corrected, { reps: 3 }));
    expect(sets(merged)).toHaveLength(3);
    expect(sets(merged).find((s) => s.id === corrected)!.reps).toBe(3);
    // Another check of its own here.
    const base = start();
    const mine = check(base, late);
    const other = mergeWorkout(check(base, early), changeSet(mine, sets(mine)[1]!.id, { reps: 3 }));
    expect(sets(other)).toHaveLength(3);
    expect(sets(other).map((s) => s.reps).sort()).toEqual([3, 6, 6]);
  });

  it('drops them all where the other side did every set', () => {
    const base = start();
    const done = real(base, 'r1', 'r2', 'r3');
    for (const merged of [mergeWorkout(check(base, early), done), mergeWorkout(done, check(base, late))]) {
      expect(sets(merged).map((s) => s.id).sort()).toEqual(['r1', 'r2', 'r3']);
    }
  });

  it('drops none done for real, past the planned ones too', () => {
    const base = start();
    const merged = mergeWorkout(real(base, 'a', 'b'), real(base, 'c', 'd'));
    expect(sets(merged)).toHaveLength(4);
  });
});

describe('swapping an exercise with a note of today and no sets', () => {
  it('keeps it, skipped, and gives the new one all the planned sets', () => {
    const w = start();
    const noted = { ...w, exercises: w.exercises.map((e, i) => (i === 0 ? { ...e, note: 'Banco tres' } : e)) };
    const swapped = swapExercise(noted, at(w, 0).id, exercise('dips'));
    expect(swapped.exercises.map((e) => e.exerciseId)).toEqual(['press', 'dips', 'row', 'curl']);
    expect(at(swapped, 0)).toMatchObject({ id: at(w, 0).id, note: 'Banco tres', skipped: true });
    expect(at(swapped, 1)).toMatchObject({ sets: 3, note: '', skipped: false });
  });
});

describe('a workout noted after its day', () => {
  const at = (day: number, hours: number, ms = 0) => new Date(2027, 0, day, hours, 0, 0, ms);

  it('is of the day it was done, and takes no real time', () => {
    const w = finish(startWorkout(push, exercises, week, sessions, 90, at(12, 9), '2027-01-11'), at(12, 10));
    expect(isPast(w)).toBe(true);
    expect(w).toMatchObject({
      date: '2027-01-11',
      startedAt: at(11, 12).toISOString(),
      finishedAt: at(11, 12).toISOString(),
    });
  });

  it('is told from one started at noon', () => {
    const w = startWorkout(push, exercises, week, sessions, 90, at(12, 12));
    expect(isPast(w)).toBe(false);
    expect(w.startedAt).toBe(at(12, 12, 1).toISOString());
    expect(finish(w, at(12, 13)).finishedAt).toBe(at(12, 13).toISOString());
  });
});
