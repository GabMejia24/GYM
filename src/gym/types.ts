import type { Cardio, LastTime, Workout } from '@/training/types';

export type Unit = 'lb' | 'kg';

export type Muscle =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'biceps'
  | 'triceps'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'calves'
  | 'abs'
  | 'other';

export type Equipment = 'barbell' | 'dumbbell' | 'machine' | 'bodyweight';

export type Measure = 'reps' | 'seconds' | 'meters';

export type Exercise = {
  id: string;
  name: string;
  muscle: Muscle;
  equipment: Equipment;
  measure: Measure;
  perSide: boolean;
  isBasic: boolean;
  note: string;
  custom: boolean;
  archived: boolean;
};

export type SessionItem = {
  id: string;
  exerciseId: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  /** Null: the usual rest. */
  restSeconds: number | null;
};

/** Only active ones. `revision` is the one these contents were read at or made on; 0 is a new one. */
export type Session = { id: string; revision: number; name: string; optional: boolean; items: SessionItem[] };

/** Weekday (Monday = 1) to the id of its session. */
export type Week = Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, string>>;

/** A workout that is neither finished nor discarded, as the server has it. `device` is the phone that left it there. */
export type OpenWorkout = { device: string; op: string; workout: Workout };

/** A finished workout, as much of it as marking its day needs. */
export type FinishedWorkout = { id: string; sessionId: string | null; date: string };

export type ExerciseVisit = Pick<Workout,'id'|'date'|'startedAt'> & {
  measure: Measure;
  done: LastTime['done'];
};

export type GymData = {
  bests?: import('@/training/progress').Best[];
  settings: {
    unit: Unit;
    restSeconds: number;
    /** The bar and the discs one has, in each unit. */
    bars: Record<Unit, number>;
    plates: Record<Unit, number[]>;
  };
  exercises: Exercise[];
  sessions: Session[];
  week: Week;
  /** Newest first. */
  open: OpenWorkout[];
  lastTimes: LastTime[];
  /** Those of the last two weeks, not discarded. */
  recent: FinishedWorkout[];
  /** The latest entries not deleted, newest first. */
  cardio: { op: string; entry: Cardio }[];
  /** `version` is the one a new number for that day has to be above. */
  steps: { date: string; steps: number; version: number }[];
};

export type Result = { ok: true } | { ok: false; message: string };
