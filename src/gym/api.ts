import type { Visit, Best } from '@/training/progress';
import type { OpenWorkout, ExerciseVisit } from '@/gym/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BodyWeight, Equipment, Exercise, ExerciseSets, GymData, Measure, Muscle, Session, TrainedWeek, Unit, Week } from '@/gym/types';
import { deviceId } from '@/offline/deviceStore';
import type { Kept } from '@/offline/outbox';
import type { Activity, Cardio, Workout } from '@/training/types';

export type DataClient = Pick<SupabaseClient, 'rpc'>;

export type ApiError = { code: string; message: string };

type Cursor = Pick<Workout,'startedAt'|'id'>;
const page = (before?:Cursor, limit=20) => ({
  p_before:before?.startedAt ?? null, p_before_id:before?.id ?? null, p_limit:limit
});

export interface GymApi {
  history(before?:Cursor, limit?:number):Promise<OpenWorkout[]>;
  consistency():Promise<Visit[]>;
  exerciseHistory(id:string):Promise<ExerciseVisit[]>;
  cardioHistory(before?:Cursor, limit?:number):Promise<GymData['cardio']>;
  stepsHistory(before?:string, limit?:number):Promise<GymData['steps']>;
  /** Of each exercise in each finished workout since that day. */
  setsSince(date: string): Promise<ExerciseSets[]>;
  /** The whole account, for the backup. */
  exportAll(): Promise<unknown>;
  /** Notes that a backup was made now. */
  noteExport(): Promise<void>;
  /** Everything of the account. A new one is started first, so it always has settings. */
  load(): Promise<GymData>;
  /** The unit and the usual rest; the bar and discs have their own. */
  saveSettings(settings: GymData['settings']): Promise<void>;
  /** The bar and discs of one unit. */
  savePlates(unit: Unit, bar: number, plates: number[]): Promise<void>;
  saveExercise(exercise: Omit<Exercise, 'custom' | 'archived'>): Promise<void>;
  archiveExercise(id: string, archived: boolean): Promise<void>;
  /** Answers the revision the session is left at. */
  saveSession(session: Session): Promise<number>;
  archiveSession(id: string): Promise<void>;
  setDay(weekday: number, sessionId: string | null): Promise<void>;
  /** Sends a document kept on this phone, whole. Only a number of the day is ever answered 'older'. */
  send(doc: Kept): Promise<'saved' | 'older'>;
}

type WorkoutRow = {
  id: string;
  session_id: string | null;
  session_name: string;
  date: string;
  started_at: string;
  finished_at: string | null;
  discarded: boolean;
  week_plan: string[];
  feeling: Workout['feeling'];
  note: string;
  deload?: boolean;
  exercises: {
    id: string;
    exercise_id: string;
    measure: Measure;
    per_side: boolean;
    sets: number;
    reps_min: number;
    reps_max: number;
    rest_seconds: number;
    skipped: boolean;
    checked_at: string | null;
    note: string;
    done: { id: string; weight: number | null; unit: Unit; reps: number; rir: number | null; done_at: string }[];
  }[];
};

type CardioRow = {
  id: string;
  activity: Activity;
  date: string;
  started_at: string;
  seconds: number;
  manual: boolean;
  deleted: boolean;
};

/** What ent_load answers. */
type Snapshot = {
  bests?: (Omit<Best,'exerciseId'> & {exercise_id:string})[];
  settings: {
    unit: Unit;
    rest_seconds: number;
    bar_lb: number;
    bar_kg: number;
    plates_lb: number[];
    plates_kg: number[];
  } | null;
  exercises: {
    id: string;
    name: string;
    muscle: Muscle;
    equipment: Equipment;
    measure: Measure;
    per_side: boolean;
    is_basic: boolean;
    note: string;
    custom: boolean;
    archived: boolean;
  }[];
  sessions: {
    id: string;
    name: string;
    optional: boolean;
    revision: number;
    items: {
      id: string;
      exercise_id: string;
      sets: number;
      reps_min: number;
      reps_max: number;
      rest_seconds: number | null;
    }[];
  }[];
  week: { weekday: keyof Week; session_id: string }[];
  open_workouts: (WorkoutRow & { device: string; op: string })[];
  last_times: {
    exercise_id: string;
    date: string;
    measure: Measure;
    sets: number;
    reps_max?: number;
    done: { weight: number | null; unit: Unit; reps: number }[];
  }[];
  recent_workouts: { id: string; session_id: string | null; date: string; deload?: boolean }[];
  weeks?: TrainedWeek[];
  body_weight?: (BodyWeight & { version: number })[];
  last_export?: string | null;
  cardio: (CardioRow & { op: string })[];
  steps: { date: string; steps: number; version: number }[];
};

// Between the shape of the phone and the one of the database. A key that may be null is always sent,
// as null: the server refuses a document without it.

const workoutFrom = (row: WorkoutRow): Workout => ({
  id: row.id,
  sessionId: row.session_id,
  sessionName: row.session_name,
  date: row.date,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
  discarded: row.discarded,
  weekPlan: row.week_plan,
  feeling: row.feeling,
  note: row.note,
  deload: row.deload ?? false,
  exercises: row.exercises.map((e) => ({
    id: e.id,
    exerciseId: e.exercise_id,
    measure: e.measure,
    perSide: e.per_side,
    sets: e.sets,
    repsMin: e.reps_min,
    repsMax: e.reps_max,
    restSeconds: e.rest_seconds,
    skipped: e.skipped,
    checkedAt: e.checked_at ?? null,
    note: e.note,
    done: e.done.map(({ done_at, ...set }) => ({ ...set, doneAt: done_at })),
  })),
});

const workoutRow = (w: Workout): WorkoutRow => ({
  id: w.id,
  session_id: w.sessionId ?? null,
  session_name: w.sessionName,
  date: w.date,
  started_at: w.startedAt,
  finished_at: w.finishedAt ?? null,
  discarded: w.discarded,
  week_plan: w.weekPlan,
  feeling: w.feeling ?? null,
  note: w.note,
  deload: w.deload ?? false,
  exercises: w.exercises.map((e) => ({
    id: e.id,
    exercise_id: e.exerciseId,
    measure: e.measure,
    per_side: e.perSide,
    sets: e.sets,
    reps_min: e.repsMin,
    reps_max: e.repsMax,
    rest_seconds: e.restSeconds,
    skipped: e.skipped,
    // Missing in what was kept before there were checks.
    checked_at: e.checkedAt ?? null,
    note: e.note,
    done: e.done.map((s) => ({
      id: s.id,
      weight: s.weight ?? null,
      unit: s.unit,
      reps: s.reps,
      rir: s.rir ?? null,
      done_at: s.doneAt,
    })),
  })),
});

const cardioFrom = ({ started_at, ...row }: CardioRow): Cardio => ({ ...row, startedAt: started_at });
const cardioRow = ({ startedAt, ...entry }: Cardio): CardioRow => ({ ...entry, started_at: startedAt });

/**
 * `alive` turns false once this account's screens are gone. From then on nothing is sent:
 * the client would sign the request as whoever is signed in by now.
 */
export function createGymApi(client: DataClient, alive: () => boolean = () => true): GymApi {
  async function send(request: PromiseLike<unknown>): Promise<unknown> {
    // A query is only sent when awaited, so checking first is enough.
    if (!alive()) throw { code: '', message: 'cancelled' } satisfies ApiError;
    const { data, error } = (await request) as { data: unknown; error: ApiError | null };
    if (error) throw { code: error.code ?? '', message: error.message } satisfies ApiError;
    return data;
  }

  const call = async (name: string, args?: Record<string, unknown>) => send(client.rpc(name, args));
  const change = async (name: string, args: Record<string, unknown>) => {
    await call(name, args);
  };
  const read = async () => (await call('ent_load')) as Snapshot;

  return {
    async history(before, limit) {
      const rows = await call('ent_history', page(before,limit)) as Snapshot['open_workouts'];
      return rows.map(({device,op,...row})=>({device,op,workout:workoutFrom(row)}));
    },
    async consistency() {
      const rows = await call('ent_consistency') as Pick<WorkoutRow,'id'|'date'|'started_at'|'session_id'|'week_plan'>[];
      return rows.map(({id,date,started_at,session_id,week_plan})=>({
        id,date,startedAt:started_at,sessionId:session_id,weekPlan:week_plan
      }));
    },
    async exerciseHistory(id) {
      const rows = await call('ent_exercise_history',{p_exercise_id:id}) as
        (Omit<ExerciseVisit,'startedAt'> & {started_at:string})[];
      return rows.map(({started_at,...row})=>({...row,startedAt:started_at}));
    },
    async cardioHistory(before, limit) {
      const rows = await call('ent_cardio_history',page(before,limit)) as Snapshot['cardio'];
      return rows.map(({op,...row})=>({op,entry:cardioFrom(row)}));
    },
    async stepsHistory(before,limit=20) {
      return await call('ent_steps_history',{p_before:before ?? null,p_limit:limit}) as GymData['steps'];
    },
    async setsSince(date) {
      const rows = (await call('ent_sets_since', { p_from: date })) as (Omit<ExerciseSets, 'exerciseId'> & {
        exercise_id: string;
      })[];
      return rows.map(({ exercise_id, ...row }) => ({ ...row, exerciseId: exercise_id }));
    },
    exportAll: () => call('ent_export'),
    noteExport: () => change('ent_note_export', {}),
    async load() {
      let found = await read();
      // No settings: the account never started, so it has no list either.
      if (!found.settings) {
        await call('ent_start');
        found = await read();
      }
      const { settings, exercises, sessions, week, open_workouts, last_times, recent_workouts, cardio, steps } = found;
      if (!settings) throw { code: '', message: 'no settings' } satisfies ApiError;
      // The screens could not show an item without its exercise, and saving would drop it unseen.
      const known = new Set(exercises.map((exercise) => exercise.id));
      if (sessions.some((session) => session.items.some((item) => !known.has(item.exercise_id)))) {
        throw { code: '', message: 'incomplete data' } satisfies ApiError;
      }
      return {
        bests:found.bests?.map(({exercise_id,...row})=>({...row,exerciseId:exercise_id})),
        settings: {
          unit: settings.unit,
          restSeconds: settings.rest_seconds,
          bars: { lb: settings.bar_lb, kg: settings.bar_kg },
          plates: { lb: settings.plates_lb, kg: settings.plates_kg },
        },
        exercises: exercises.map(({ per_side, is_basic, ...exercise }) => ({
          ...exercise,
          perSide: per_side,
          isBasic: is_basic,
        })),
        sessions: sessions.map(({ items, ...session }) => ({
          ...session,
          items: items.map((item) => ({
            id: item.id,
            exerciseId: item.exercise_id,
            sets: item.sets,
            repsMin: item.reps_min,
            repsMax: item.reps_max,
            restSeconds: item.rest_seconds,
          })),
        })),
        week: Object.fromEntries(week.map((day) => [day.weekday, day.session_id])) as Week,
        open: open_workouts.map(({ device, op, ...row }) => ({ device, op, workout: workoutFrom(row) })),
        lastTimes: last_times.map(({ exercise_id, reps_max, ...last }) => ({
          ...last,
          exerciseId: exercise_id,
          repsMax: reps_max,
        })),
        recent: recent_workouts.map(({ session_id, ...done }) => ({ ...done, sessionId: session_id })),
        cardio: cardio.map(({ op, ...row }) => ({ op, entry: cardioFrom(row) })),
        steps,
        weeks: found.weeks,
        bodyWeight: found.body_weight,
        lastExport: found.last_export,
      };
    },

    async send(doc) {
      if (doc.kind === 'steps') {
        const { date, steps } = doc.body;
        return (await call('ent_save_steps', { p_date: date, p_version: doc.version, p_steps: steps })) as
          | 'saved'
          | 'older';
      }
      if (doc.kind === 'weight') {
        const { date, weight, unit } = doc.body;
        return (await call('ent_save_body_weight', {
          p_date: date,
          p_version: doc.version,
          p_weight: weight,
          p_unit: unit,
        })) as 'saved' | 'older';
      }
      const args = { p_op: doc.op, p_known: doc.known };
      if (doc.kind === 'cardio') await call('ent_save_cardio', { ...args, p_cardio: cardioRow(doc.body) });
      else await call('ent_save_workout', { p_device: deviceId(), ...args, p_workout: workoutRow(doc.body) });
      return 'saved';
    },

    saveSettings: ({ unit, restSeconds }) => change('ent_save_settings', { p_unit: unit, p_rest_seconds: restSeconds }),
    savePlates: (unit, bar, plates) => change('ent_save_plates', { p_unit: unit, p_bar: bar, p_plates: plates }),
    saveExercise: (e) =>
      change('ent_save_exercise', {
        p_id: e.id,
        p_name: e.name,
        p_muscle: e.muscle,
        p_equipment: e.equipment,
        p_measure: e.measure,
        p_per_side: e.perSide,
        p_is_basic: e.isBasic,
        p_note: e.note,
      }),
    archiveExercise: (id, archived) => change('ent_archive_exercise', { p_id: id, p_archived: archived }),
    saveSession: async ({ id, revision, name, optional, items }) =>
      (await call('ent_save_session', {
        p_id: id,
        p_revision: revision,
        p_name: name,
        p_optional: optional,
        p_items: items.map((item) => ({
          id: item.id,
          exercise_id: item.exerciseId,
          sets: item.sets,
          reps_min: item.repsMin,
          reps_max: item.repsMax,
          rest_seconds: item.restSeconds,
        })),
      })) as number,
    archiveSession: (id) => change('ent_archive_session', { p_id: id }),
    setDay: (weekday, sessionId) => change('ent_set_day', { p_weekday: weekday, p_session_id: sessionId }),
  };
}
