import type { GymData } from '@/gym/types';
import { deviceStore } from '@/offline/deviceStore';

/** Changes when the shape of `GymData` does, so an older copy is ignored. */
const VERSION = 3;

const keyOf = (userId: string) => `entreno:data:${userId}`;

/** What a value read back has to be, field by field, for the screens not to fail on it. */
type Check = (value: unknown) => boolean;

const text: Check = (value) => typeof value === 'string';
const number: Check = (value) => typeof value === 'number';
const flag: Check = (value) => typeof value === 'boolean';
const orNull =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const listOf =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(check);
const shape =
  (fields: Record<string, Check>): Check =>
  (value) =>
    typeof value === 'object' &&
    value !== null &&
    Object.entries(fields).every(([key, check]) => check((value as Record<string, unknown>)[key]));

const unit: Check = (value) => value === 'kg' || value === 'lb';
const set = { weight: orNull(number), unit, reps: number };
const workout = shape({
  id: text,
  sessionName: text,
  date: text,
  startedAt: text,
  finishedAt: orNull(text),
  discarded: flag,
  weekPlan: listOf(text),
  exercises: listOf(
    shape({
      id: text,
      exerciseId: text,
      measure: text,
      sets: number,
      repsMin: number,
      repsMax: number,
      restSeconds: number,
      done: listOf(shape({ ...set, id: text })),
    }),
  ),
});

const isGymData = shape({
  bests: value=>value===undefined || listOf(shape({...set,exerciseId:text,measure:text}))(value),
  settings: shape({
    unit,
    restSeconds: number,
    bars: shape({ kg: number, lb: number }),
    plates: shape({ kg: listOf(number), lb: listOf(number) }),
  }),
  exercises: listOf(shape({ id: text, name: text })),
  sessions: listOf(shape({ id: text, items: Array.isArray })),
  week: shape({}),
  open: listOf(shape({ device: text, op: text, workout })),
  lastTimes: listOf(shape({ exerciseId: text, date: text, measure: text, sets: number, done: listOf(shape(set)) })),
  weeks: value=>value===undefined || listOf(shape({week:text,deload:flag}))(value),
  bodyWeight: value=>value===undefined || listOf(shape({date:text,weight:orNull(number),unit,version:number}))(value),
  recent: listOf(shape({ id: text, sessionId: orNull(text), date: text })),
  cardio: listOf(
    shape({
      op: text,
      entry: shape({ id: text, activity: text, date: text, startedAt: text, seconds: number, manual: flag, deleted: flag }),
    }),
  ),
  steps: listOf(shape({ date: text, steps: number, version: number })),
});

/** Null when there is no copy, or it is damaged or of another shape. */
export function loadData(userId: string): { data: GymData; savedAt: number } | null {
  const stored = deviceStore.read(keyOf(userId)) as { version?: number; savedAt?: number; data?: unknown } | null;
  if (stored?.version !== VERSION || typeof stored.savedAt !== 'number' || !isGymData(stored.data)) return null;
  return { data: stored.data as GymData, savedAt: stored.savedAt };
}

export function saveData(userId: string, data: GymData): void {
  deviceStore.set(keyOf(userId), JSON.stringify({ version: VERSION, savedAt: Date.now(), data }));
}

/** Removes the copy of the account's data. What is not sent yet stays: only its account sends it. */
export function clearAccount(userId: string): void {
  deviceStore.remove(keyOf(userId));
  deviceStore.remove(progressKey(userId));
}

// Detailed workouts are much larger than the per-week and per-exercise summaries.
export const HISTORY_LIMIT = 40;

const progressKey = (user:string) => 'entreno:progress:'+user;
export type ProgressCache = {
  history?: GymData['open'];
  visits?: import('@/training/progress').Visit[];
  exercise?: { id:string; rows:import('@/gym/types').ExerciseVisit[] };
  /** Of this week and the one before, when they were read. */
  sets?: import('@/gym/types').ExerciseSets[];
  cardio?: GymData['cardio'];
  steps?: GymData['steps'];
};

const optional = (check:Check):Check => v=>v===undefined || check(v);
const visit = {id:text,date:text,startedAt:text};
const validProgress = shape({
  history: optional(listOf(shape({device:text,op:text,workout}))),
  visits: optional(listOf(shape({...visit,sessionId:orNull(text),weekPlan:listOf(text)}))),
  exercise: optional(shape({id:text,rows:listOf(shape({...visit,measure:text,done:listOf(shape(set))}))})),
  sets: optional(listOf(shape({id:text,date:text,exerciseId:text,sets:number}))),
  cardio: optional(listOf(shape({op:text,entry:shape({...visit,activity:text,seconds:number,deleted:flag,manual:flag})}))),
  steps: optional(listOf(shape({date:text,steps:number,version:number}))),
});

export function loadProgress(user:string):ProgressCache {
  const data = deviceStore.read(progressKey(user));
  return validProgress(data) ? data as ProgressCache : {};
}

export function saveProgress(user:string,patch:ProgressCache) {
  const data = { ...loadProgress(user), ...patch };
  // History pages and individual confirmations both arrive newest first.
  if (data.history) data.history = data.history.slice(0, HISTORY_LIMIT);
  deviceStore.set(progressKey(user), JSON.stringify(data));
}
