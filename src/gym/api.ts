import type { SupabaseClient } from '@supabase/supabase-js';
import type { Equipment, Exercise, GymData, Measure, Muscle, Session, Unit, Week } from '@/gym/types';

export type DataClient = Pick<SupabaseClient, 'rpc'>;

export type ApiError = { code: string; message: string };

export interface GymApi {
  /** Everything of the account. A new one is started first, so it always has settings. */
  load(): Promise<GymData>;
  saveSettings(settings: GymData['settings']): Promise<void>;
  saveExercise(exercise: Omit<Exercise, 'custom' | 'archived'>): Promise<void>;
  archiveExercise(id: string, archived: boolean): Promise<void>;
  /** Answers the revision the session is left at. */
  saveSession(session: Session): Promise<number>;
  archiveSession(id: string): Promise<void>;
  setDay(weekday: number, sessionId: string | null): Promise<void>;
}

/** What ent_load answers. */
type Snapshot = {
  settings: { unit: Unit; rest_seconds: number } | null;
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
};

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
    async load() {
      let found = await read();
      // No settings: the account never started, so it has no list either.
      if (!found.settings) {
        await call('ent_start');
        found = await read();
      }
      const { settings, exercises, sessions, week } = found;
      if (!settings) throw { code: '', message: 'no settings' } satisfies ApiError;
      // The screens could not show an item without its exercise, and saving would drop it unseen.
      const known = new Set(exercises.map((exercise) => exercise.id));
      if (sessions.some((session) => session.items.some((item) => !known.has(item.exercise_id)))) {
        throw { code: '', message: 'incomplete data' } satisfies ApiError;
      }
      return {
        settings: { unit: settings.unit, restSeconds: settings.rest_seconds },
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
      };
    },

    saveSettings: ({ unit, restSeconds }) => change('ent_save_settings', { p_unit: unit, p_rest_seconds: restSeconds }),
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
