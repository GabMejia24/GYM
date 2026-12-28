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

export type GymData = {
  settings: { unit: Unit; restSeconds: number };
  exercises: Exercise[];
  sessions: Session[];
  week: Week;
};

export type Result = { ok: true } | { ok: false; message: string };
