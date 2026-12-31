import type { Measure, Unit } from '@/gym/types';

/** The weight and unit are the ones it was written down with; a change of unit never rewrites them. */
export type DoneSet = { id: string; weight: number | null; unit: Unit; reps: number; rir: number | null; doneAt: string };

export type WorkoutExercise = {
  id: string;
  exerciseId: string;
  measure: Measure;
  perSide: boolean;
  /** What was planned that day, as are the reps and the rest. */
  sets: number;
  repsMin: number;
  repsMax: number;
  restSeconds: number;
  skipped: boolean;
  /** When it was checked off on Hoy; null when it was not. */
  checkedAt: string | null;
  note: string;
  done: DoneSet[];
};

export type Workout = {
  id: string;
  sessionId: string | null;
  sessionName: string;
  /** Local YYYY-MM-DD. */
  date: string;
  startedAt: string;
  finishedAt: string | null;
  discarded: boolean;
  /** The session of each planned day of that week, optional ones left out, for the streak; one may repeat. */
  weekPlan: string[];
  feeling: 'low' | 'good' | 'strong' | null;
  note: string;
  /** Half the sets at the same weight; no last time for the next. Missing in what was kept before there were any. */
  deload?: boolean;
  exercises: WorkoutExercise[];
};

export type LastTime = {
  /** The one of the library. */
  exerciseId: string;
  date: string;
  measure: Measure;
  /** What was planned that day. */
  sets: number;
  /** The top of the range planned that day. Missing in a copy cached before it was kept. */
  repsMax?: number;
  done: Pick<DoneSet, 'weight' | 'unit' | 'reps'>[];
};

export type Target = { weight: number | null; reps: number };

export type Activity = 'walk' | 'run' | 'bike' | 'elliptical' | 'stairs';

export type Cardio = {
  id: string;
  activity: Activity;
  date: string;
  startedAt: string;
  seconds: number;
  manual: boolean;
  deleted: boolean;
};
