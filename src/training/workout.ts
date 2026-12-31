import { newItem, WEEKDAYS } from '@/gym/plan';
import type { Exercise, Session, Unit, Week } from '@/gym/types';
import type { DoneSet, Target, Workout, WorkoutExercise } from '@/training/types';
import { toUnit } from '@/training/weights';

// Changes of a workout. None of them modifies the one it receives. The ids that point at an exercise are
// WorkoutExercise.id, not the one of the library: after a swap the same exercise may appear twice.

/** The start given to a workout noted after its day: its time is not known, and noon keeps it on that day. */
const noonOf = (date: string) => new Date(`${date}T12:00`);

/**
 * Whether it was noted after its day, so it has no real times. Told by its start, as the server keeps no
 * mark of it: one taken from the clock is never on the very millisecond of noon, see `startOf`.
 */
export const isPast = (w: Pick<Workout, 'date' | 'startedAt'>) => Date.parse(w.startedAt) === noonOf(w.date).getTime();

function startOf(now: Date) {
  const noon = noonOf(localDate(now)).getTime();
  return now.getTime() === noon ? new Date(noon + 1) : now;
}

export const deloadSets = (sets: number) => Math.ceil(sets / 2);

/** `past` is the local day it was done on, for one noted afterwards. A deload has half the sets, rounded up. */
export function startWorkout(
  session: Session,
  exercises: Exercise[],
  week: Week,
  sessions: Session[],
  usualRest: number,
  now: Date,
  past?: string,
  deload = false,
): Workout {
  const library = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const counted = new Set(sessions.filter((s) => !s.optional).map((s) => s.id));
  const weekPlan = WEEKDAYS.flatMap(({ weekday }) => week[weekday] ?? []).filter((id) => counted.has(id));
  return {
    id: crypto.randomUUID(),
    sessionId: session.id,
    sessionName: session.name,
    date: past ?? localDate(now),
    startedAt: (past ? noonOf(past) : startOf(now)).toISOString(),
    finishedAt: null,
    discarded: false,
    weekPlan,
    feeling: null,
    note: '',
    deload,
    exercises: session.items.flatMap((item) => {
      const exercise = library.get(item.exerciseId);
      // Dropped on purpose: without its exercise there is nothing to show or to measure it by.
      return exercise ? planned(exercise, {
            ...item,
            sets: deload ? deloadSets(item.sets) : item.sets,
            restSeconds: item.restSeconds ?? usualRest,
          }) : [];
    }),
  };
}

export function addSet(w: Workout, exerciseId: string, set: DoneSet): Workout {
  if (w.exercises.some((e) => e.done.some((s) => s.id === set.id))) return w;
  return changeExercise(w, exerciseId, (e) => ({ ...e, done: [...e.done, set] }));
}

type Correction = Pick<DoneSet, 'weight' | 'unit' | 'reps' | 'rir'>;

/** A set noted by a check becomes the user's own once corrected: unchecking no longer removes it. */
export function changeSet(w: Workout, setId: string, change: Partial<Correction>): Workout {
  return changeDone(w, (set, e) => {
    const same = Object.entries(change).every(([key, value]) => set[key as keyof Correction] === value);
    if (set.id !== setId || same) return set;
    const at = Date.parse(set.doneAt);
    const byCheck = !!e.checkedAt && Date.parse(e.checkedAt) === at;
    // What tells the sets of a check is their instant, so this one moves off it.
    return { ...set, ...change, doneAt: byCheck ? new Date(at + 1).toISOString() : set.doneAt };
  });
}

export function removeSet(w: Workout, setId: string): Workout {
  return changeDone(w, (set) => (set.id === setId ? null : set));
}

export function skipExercise(w: Workout, id: string, skipped: boolean): Workout {
  return changeExercise(w, id, (e) => (e.skipped === skipped ? e : { ...e, skipped }));
}

/**
 * With sets done, the old one stays, skipped and with its plan, so it does not count as complete next time.
 * The new one gets the remaining sets. One with only a note of today stays too, so the note is not lost.
 */
export function swapExercise(w: Workout, id: string, by: Exercise): Workout {
  if (!w.exercises.some((e) => e.id === id && e.exerciseId !== by.id)) return w;
  const exercises = w.exercises.flatMap((old) => {
    if (old.id !== id) return old;
    const done = old.done.length;
    const range = by.measure === old.measure ? old : newItem(by);
    const next = planned(by, {
      sets: done ? Math.max(1, old.sets - done) : old.sets,
      repsMin: range.repsMin,
      repsMax: range.repsMax,
      restSeconds: old.restSeconds,
    });
    return done || old.note ? [{ ...old, skipped: true }, next] : next;
  });
  return { ...w, exercises };
}

export function addExercise(w: Workout, exercise: Exercise, usualRest: number): Workout {
  const added = planned(exercise, { ...newItem(exercise), restSeconds: usualRest });
  return { ...w, exercises: [...w.exercises, added] };
}

/** Checked off, or with every planned set done. */
export function isDone(e: WorkoutExercise): boolean {
  return !!e.checkedAt || e.done.length >= e.sets;
}

/**
 * The weight set number `place` of the exercise starts with, and its unit. While every set done is at the
 * weight planned for it, its own target; once one is not, what was last done, as written down. `targets`
 * are those of all its sets, in `unit`.
 */
export function weightFor(
  e: WorkoutExercise,
  targets: Target[],
  place: number,
  unit: Unit,
): { weight: number | null; unit: Unit } {
  const targetOf = (i: number) => (targets[i] ?? targets.at(-1))!.weight;
  // Converting there and back does not give the same number, so near counts as the same.
  const near = unit === 'kg' ? 0.5 : 1;
  const changed = e.done.some((set, i) => {
    const target = targetOf(i);
    if (set.weight === null || target === null) return set.weight !== target;
    if (set.unit === unit) return set.weight !== target;
    return Math.abs(toUnit(set.weight, set.unit, unit) - target) > near;
  });
  if (!changed) return { weight: targetOf(place), unit };
  const latest = e.done.reduce((found, set) => (Date.parse(set.doneAt) >= Date.parse(found.doneAt) ? set : found));
  return { weight: latest.weight, unit: latest.unit };
}

/**
 * Marks it done and notes the planned sets still missing, at the same instant. `targets` are those of
 * all its sets, in `unit`; with none, only the mark is made. Nothing happens to one already done.
 */
export function checkExercise(w: Workout, id: string, targets: Target[], unit: Unit, now: Date): Workout {
  const doneAt = now.toISOString();
  return changeExercise(w, id, (e) => {
    if (isDone(e)) return e;
    const missing = targets.slice(e.done.length, e.sets).map((target, i) => {
      const weight = weightFor(e, targets, e.done.length + i, unit);
      return { id: crypto.randomUUID(), ...weight, reps: target.reps, rir: null, doneAt };
    });
    return { ...e, checkedAt: doneAt, done: [...e.done, ...missing] };
  });
}

/**
 * Removes the mark and the sets noted with it, which are those of its instant. A workout left with nothing
 * noted is discarded, as a check by mistake must not leave one open.
 */
export function uncheckExercise(w: Workout, id: string): Workout {
  const next = changeExercise(w, id, (e) => {
    if (!e.checkedAt) return e;
    const at = Date.parse(e.checkedAt);
    return { ...e, checkedAt: null, done: e.done.filter((s) => Date.parse(s.doneAt) !== at) };
  });
  const empty = !next.note && !next.feeling && next.exercises.every((e) => !e.done.length && !e.checkedAt && !e.note);
  return next !== w && empty ? { ...next, discarded: true } : next;
}

/** The next unfinished one, going round; null when all are done or skipped. */
export function nextExercise(w: Workout, currentId: string): string | null {
  const after = w.exercises.findIndex((e) => e.id === currentId) + 1;
  const inOrder = [...w.exercises.slice(after), ...w.exercises.slice(0, after)];
  return inOrder.find((e) => !e.skipped && !isDone(e))?.id ?? null;
}

/** The one under way, which is the last noted while it is neither done nor skipped; else the next one. */
export function exerciseUpNext(w: Workout): string | null {
  const last = lastNoted(w)?.exerciseId;
  const under = w.exercises.find((e) => e.id === last && !e.skipped && !isDone(e));
  return under ? under.id : nextExercise(w, last ?? '');
}

/** The latest set or check of the workout, and whether it was a set; null when there is none. */
export function lastNoted(w: Workout): { at: string; exerciseId: string; bySet: boolean } | null {
  const noted = w.exercises.flatMap((e) => [
    ...e.done.map((s) => ({ at: s.doneAt, exerciseId: e.id, bySet: true })),
    ...(e.checkedAt ? [{ at: e.checkedAt, exerciseId: e.id, bySet: false }] : []),
  ]);
  // At the same instant the set stays first.
  return noted.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null;
}

/** One noted after its day ends when it starts: how long it took is not known. */
export function finish(w: Workout, now: Date): Workout {
  return { ...w, finishedAt: isPast(w) ? w.startedAt : now.toISOString() };
}

/**
 * For two copies of the same workout that went their own ways: the server's, plus the exercises and sets
 * that only this phone's has, matched by id. What was removed on one side may come back. No set done for
 * real is lost; those made by a check only fill what is still missing of the planned ones.
 * A set both have is as it is here, and so is what was skipped. A finish and what was written here stay.
 * A discard made only here does not: it was decided without seeing the server's sets.
 */
export function mergeWorkout(server: Workout, local: Workout): Workout {
  const there = new Set(server.exercises.flatMap((e) => e.done.map((s) => s.id)));
  const here = new Map(local.exercises.map((e) => [e.id, e]));
  const corrected = new Map(local.exercises.flatMap((e) => e.done.map((s) => [s.id, s])));
  const asHere = (set: DoneSet): DoneSet => {
    const mine = corrected.get(set.id);
    if (!mine) return set;
    const { weight, unit, reps, rir } = mine;
    const differs = weight !== set.weight || unit !== set.unit || reps !== set.reps || rir !== set.rir;
    // With a correction goes its instant, which may have moved off that of a check.
    return differs ? { ...set, weight, unit, reps, rir, doneAt: mine.doneAt } : set;
  };
  const made = (set: DoneSet, checkedAt: string | null | undefined) =>
    !!checkedAt && Date.parse(set.doneAt) === Date.parse(checkedAt);
  const merged = server.exercises.map((e) => {
    const mine = here.get(e.id);
    const checkedAt = e.checkedAt ?? mine?.checkedAt ?? null;
    // The server's first. Each set goes by the check of the copy it comes from.
    const theirs = e.done.map((s) => {
      const set = asHere(s);
      return { set, byCheck: made(set, set === s ? e.checkedAt : mine?.checkedAt) };
    });
    const extra = (mine?.done ?? [])
      .filter((s) => !there.has(s.id))
      .map((set) => ({ set, byCheck: made(set, mine!.checkedAt) }));
    const all = [...theirs, ...extra];
    let room = e.sets - all.filter((x) => !x.byCheck).length;
    const kept = all.filter((x) => !x.byCheck || room-- > 0);
    // Those of a check take the instant of the mark kept, so that unchecking takes them back.
    const done = kept.map(({ set, byCheck }) =>
      byCheck && !made(set, checkedAt) ? { ...set, doneAt: checkedAt! } : set,
    );
    // In the order they were done, which is the one the next time goes by.
    if (kept.some((x) => extra.includes(x))) done.sort((a, b) => Date.parse(a.doneAt) - Date.parse(b.doneAt));
    return {
      ...e,
      skipped: mine ? mine.skipped : e.skipped,
      checkedAt,
      note: mine?.note || e.note,
      done,
    };
  });
  const shared = new Set(server.exercises.map((e) => e.id));
  const added = local.exercises
    .filter((e) => !shared.has(e.id))
    .map((e) => ({ ...e, done: e.done.filter((s) => !there.has(s.id)) }));
  return {
    ...server,
    finishedAt: server.finishedAt ?? local.finishedAt,
    note: local.note || server.note,
    feeling: local.feeling ?? server.feeling,
    exercises: [...merged, ...added],
  };
}

/** The same training as another workout: nothing of it shares an id with the original. */
export function copyWorkout(w: Workout): Workout {
  const renamed = <T extends { id: string }>(item: T): T => ({ ...item, id: crypto.randomUUID() });
  return renamed({ ...w, exercises: w.exercises.map((e) => renamed({ ...e, done: e.done.map(renamed) })) });
}

export function needsWeight(exercise: Exercise): boolean {
  return exercise.equipment !== 'bodyweight';
}

/** An exercise of the workout with nothing done yet. */
function planned(
  exercise: Exercise,
  plan: Pick<WorkoutExercise, 'sets' | 'repsMin' | 'repsMax' | 'restSeconds'>,
): WorkoutExercise {
  const { sets, repsMin, repsMax, restSeconds } = plan;
  return {
    id: crypto.randomUUID(),
    exerciseId: exercise.id,
    measure: exercise.measure,
    perSide: exercise.perSide,
    sets,
    repsMin,
    repsMax,
    restSeconds,
    skipped: false,
    checkedAt: null,
    note: '',
    done: [],
  };
}

// Both answer the very workout they were given when `change` gives back all it was given.

function changeExercise(w: Workout, id: string, change: (e: WorkoutExercise) => WorkoutExercise): Workout {
  const exercises = w.exercises.map((e) => (e.id === id ? change(e) : e));
  return exercises.some((e, i) => e !== w.exercises[i]) ? { ...w, exercises } : w;
}

/** A set for which `change` answers null is removed. */
function changeDone(w: Workout, change: (set: DoneSet, of: WorkoutExercise) => DoneSet | null): Workout {
  const exercises = w.exercises.map((e) => {
    const done = e.done.flatMap((set) => change(set, e) ?? []);
    const same = done.length === e.done.length && done.every((set, i) => set === e.done[i]);
    return same ? e : { ...e, done };
  });
  return exercises.some((e, i) => e !== w.exercises[i]) ? { ...w, exercises } : w;
}

/** By the local date of the device. */
export function localDate(date: Date) {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
