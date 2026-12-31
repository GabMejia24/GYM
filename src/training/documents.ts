import type { BodyWeight, FinishedWorkout, GymData } from '@/gym/types';
import { isDaily, type Kept } from '@/offline/outbox';
import type { Cardio, LastTime, Workout } from '@/training/types';

// What the screens see, from two sources: the documents kept on this phone and the last reading of the server.

export type Reading = Pick<GymData, 'open' | 'lastTimes' | 'cardio' | 'steps' | 'bodyWeight'>;

/** Whether a reading that started after this phone first saw `doc` as it is has arrived. */
export type ReadSince = (doc: Kept) => boolean;

type KeptWorkout = Extract<Kept, { kind: 'workout' }>;

export const isWorkout = (doc: Kept): doc is KeptWorkout => doc.kind === 'workout';

/** Which contents these are: another change gives another one. */
export const stateOf = (doc: Kept) => String(isDaily(doc) ? doc.version : doc.op);

export const isPending = (doc: Kept) => doc.refused === undefined && doc.version > doc.sent;

/** Refused for not following from the server's copy, which a new reading may settle. */
export const isOutdated = (doc: Kept) => doc.refused === 'out_of_date' || doc.refused === 'other_device';

/** The server has it, and what was read since says how it stands now. */
export const isSettled = (doc: Kept, readSince: ReadSince) =>
  doc.refused === undefined && doc.version <= doc.sent && readSince(doc);

const newestFirst = (a: { startedAt: string }, b: { startedAt: string }) =>
  Date.parse(b.startedAt) - Date.parse(a.startedAt);

/** The open workout of this phone, with the op of the server's copy when it is made from that one. */
export function openWorkout(
  docs: Kept[],
  data: Reading,
  device: string,
  readSince: ReadSince,
): { workout: Workout; base?: string } | null {
  const onPhone = docs.filter(isWorkout);
  const found = onPhone.flatMap((doc): { workout: Workout; base?: string }[] => {
    if (doc.body.finishedAt || doc.body.discarded) return [];
    const server = data.open.find((o) => o.workout.id === doc.id);
    const here = server?.device === device;
    // Closed or taken by another phone: no longer this one's to go on with.
    if (isOutdated(doc) && readSince(doc) && !here) return [];
    if (!isSettled(doc, readSince)) return [{ workout: doc.body }];
    if (!server || !here) return [];
    return [server.op === doc.op ? { workout: doc.body } : { workout: server.workout, base: server.op }];
  });
  // Of this phone and no longer kept on it.
  for (const o of data.open) {
    if (o.device === device && !onPhone.some((doc) => doc.id === o.workout.id)) {
      found.push({ workout: o.workout, base: o.op });
    }
  }
  return found.sort((a, b) => newestFirst(a.workout, b.workout))[0] ?? null;
}

/**
 * The server's open workout of another phone, unless this one has already taken it over. One with sets
 * refused here comes first, as taking it over is their way through.
 */
export function openElsewhere(docs: Kept[], data: Reading, device: string, readSince: ReadSince) {
  const docOf = (id: string) => docs.find((d) => isWorkout(d) && d.id === id);
  const found = data.open.filter((o) => {
    if (o.device === device) return false;
    const doc = docOf(o.workout.id);
    if (!doc) return true;
    return doc.refused === undefined ? isSettled(doc, readSince) : isOutdated(doc) && readSince(doc);
  });
  return found.find((o) => docOf(o.workout.id)?.refused !== undefined) ?? found[0] ?? null;
}

/** What the user can do about a refused document. */
export type WayOut = 'merge' | 'useLocal' | 'useRemote' | 'retry' | 'takeOver' | 'keepApart' | 'discard';

/**
 * The ways out of a refused document that is left for the user; null when it is not refused, or what is
 * read from the server may still put it right. Only ways that can work are offered.
 */
export function waysOut(
  doc: Kept,
  data: Reading,
  device: string,
  readSince: ReadSince,
  elsewhere: string | undefined,
): WayOut[] | null {
  if (doc.refused === undefined) return null;
  if (!isOutdated(doc)) return ['retry', 'discard'];
  if (!readSince(doc)) return null;
  if (doc.kind === 'workout') {
    const server = data.open.find((o) => o.workout.id === doc.id);
    // Still open there: its sets and the ones corrected here can go together, unless it was deleted here.
    if (doc.correction) return server && !doc.body.discarded ? ['merge', 'useLocal', 'useRemote'] : ['useLocal', 'useRemote'];
    // Closed there: what is here can only go as another workout.
    if (!server) return doc.body.discarded ? ['discard'] : ['keepApart', 'discard'];
    if (server.device === device) return null;
    if (doc.id === elsewhere) return ['takeOver', 'discard'];
    // Not the one to take over yet: it will be once the other is settled, so it has no way out until then.
    return doc.body.discarded ? ['discard'] : [];
  }
  if (doc.kind === 'cardio') {
    // Deleted here and no longer there: the two agree, and it is forgotten by itself.
    if (doc.body.deleted) return null;
    return data.cardio.some((c) => c.entry.id === doc.id && !c.entry.deleted) ? null : ['discard'];
  }
  return ['retry', 'discard'];
}

/** The finished workouts the server told of and those still on the phone, each once. */
export function finishedWorkouts(docs: Kept[], recent: FinishedWorkout[]): FinishedWorkout[] {
  const found = new Map(recent.map((workout) => [workout.id, workout]));
  for (const { body } of docs.filter(isWorkout)) {
    const { id, sessionId, date, finishedAt, discarded, deload } = body;
    if (discarded) found.delete(id);
    if (finishedAt && !discarded) found.set(id, { id, sessionId, date, deload });
  }
  return [...found.values()];
}

export function cardioList(docs: Kept[], data: Reading, readSince: ReadSince): Cardio[] {
  const entries = new Map(data.cardio.map(({ entry }) => [entry.id, entry]));
  for (const doc of docs) {
    if (doc.kind === 'cardio' && !isSettled(doc, readSince)) entries.set(doc.id, doc.body);
  }
  return [...entries.values()].filter((entry) => !entry.deleted).sort(newestFirst);
}

export function stepsOn(docs: Kept[], data: Reading, date: string, readSince: ReadSince): number | null {
  const doc = docs.find((d) => d.kind === 'steps' && d.id === date);
  if (doc?.kind === 'steps' && !isSettled(doc, readSince)) return doc.body.steps;
  return data.steps.find((day) => day.date === date)?.steps ?? null;
}

/** By day, the oldest first, without the deleted ones. */
export function bodyWeights(docs: Kept[], data: Reading, readSince: ReadSince): BodyWeight[] {
  const days = new Map((data.bodyWeight ?? []).map(({ date, weight, unit }): [string, BodyWeight] => [date, { date, weight, unit }]));
  for (const doc of docs) if (doc.kind === 'weight' && !isSettled(doc, readSince)) days.set(doc.id, doc.body);
  return [...days.values()].filter((day) => day.weight !== null).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The last finished workout with sets of the exercise, on the phone or on the server; a deload is none,
 * on either. Within a workout
 * the choice is the server's: the occurrence with most sets done, then the first.
 */
export function lastTimeOf(docs: Kept[], data: Reading, exerciseId: string, history?: GymData['open']): LastTime | undefined {
  let here: LastTime | undefined;
  const merged = new Map(history?.map(r=>[r.workout.id,r.workout]));
  for (const doc of docs.filter(isWorkout)) merged.set(doc.id,doc.body);
  const finished = [...merged.values()]
    .filter((w) => w.finishedAt && !w.discarded && !w.deload)
    .sort(newestFirst);
  for (const workout of finished) {
    const [most] = workout.exercises
      .filter((e) => e.exerciseId === exerciseId && e.done.length)
      .sort((a, b) => b.done.length - a.done.length);
    if (!most) continue;
    const { measure, sets, repsMax, done } = most;
    const numbers = done.map(({ weight, unit, reps }) => ({ weight, unit, reps }));
    here = { exerciseId, date: workout.date, measure, sets, repsMax, done: numbers };
    break;
  }
  const there = data.lastTimes.find((last) => last.exerciseId === exerciseId);
  // A removed last performance must not come back from the old summary.
  if (there && history?.some(({workout:w})=>w.date===there.date &&
      w.exercises.some(e=>e.exerciseId===exerciseId && e.done.length))) return here;
  return here && (!there || here.date >= there.date) ? here : there;
}
