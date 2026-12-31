import { createClient } from '@supabase/supabase-js';
import type { DataClient } from '@/gym/api';

// The functions of the database, in memory. Requests go through the real client, and each
// function repeats the few rules that the screens depend on.

type Row = Record<string, unknown>;
type Tables = {
  ent_settings: Row[];
  ent_exercises: Row[];
  ent_sessions: Row[];
  ent_session_items: Row[];
  ent_week: Row[];
  /** As the phone sends them, plus `device` and `op`. */
  ent_workouts: Row[];
  ent_cardio: Row[];
  ent_steps: Row[];
  ent_body_weight: Row[];
};
type Failure = { code: string; message: string };

export const exerciseRow = (id: string, name: string, extra: Row = {}): Row => ({
  id,
  name,
  muscle: 'chest',
  equipment: 'barbell',
  measure: 'reps',
  per_side: false,
  is_basic: false,
  note: '',
  custom: false,
  archived_at: null,
  ...extra,
});

/** The two every started account of these tests has. */
const STARTING = () => [
  exerciseRow('press', 'Press de banca', { is_basic: true }),
  exerciseRow('curl', 'Curl martillo', { muscle: 'biceps', equipment: 'dumbbell' }),
];

/** A row as ent_load answers it. */
const exerciseJson = ({ archived_at, ...row }: Row) => ({ ...row, archived: archived_at !== null });
const revisionOf = (row: Row) => Number(row.revision ?? 1);
const ITEM_FIELDS = ['id', 'exercise_id', 'sets', 'reps_min', 'reps_max', 'rest_seconds'] as const;
const itemJson = (item: Row) => Object.fromEntries(ITEM_FIELDS.map((field) => [field, item[field] ?? null]));
const byName = (a: Row, b: Row) => String(a.name).localeCompare(String(b.name));
const byPosition = (a: Row, b: Row) => Number(a.position) - Number(b.position);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const nameOf = (row: Row) => String(row.name).trim().toLowerCase();
const latestFirst = (a: Row, b: Row) => Date.parse(String(b.started_at)) - Date.parse(String(a.started_at));
const refusal = (message: string): Failure => ({ code: 'P0001', message });

/** A key that may be null has to be there all the same. */
function requireKeys(row: Row, keys: string[]) {
  if (keys.some((key) => !(key in row))) throw refusal('missing_value');
}

const exercisesOf = (workout: Row) => workout.exercises as (Row & { done: Row[] })[];

function mondayOf(date: string) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** Finished and not discarded, of the last 14 days. */
function recentWorkouts(workouts: Row[]) {
  const from = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return workouts
    .filter((w) => w.finished_at && !w.discarded && String(w.date) >= from)
    .sort(latestFirst)
    .map(({ id, session_id, date, deload = false }) => ({ id, session_id, date, deload }));
}

/** For each exercise, the sets of the last finished workout that has any. */
function lastTimes(workouts: Row[]) {
  const found = new Map<unknown, Row>();
  for (const workout of workouts.filter((w) => w.finished_at && !w.discarded && !w.deload).sort(latestFirst)) {
    for (const exercise of [...exercisesOf(workout)].sort((a, b) => b.done.length - a.done.length)) {
      if (!exercise.done.length || found.has(exercise.exercise_id)) continue;
      const { exercise_id, measure, sets, reps_max } = exercise;
      const done = exercise.done.map(({ weight, unit, reps }) => ({ weight, unit, reps }));
      found.set(exercise_id, { exercise_id, date: workout.date, measure, sets, reps_max, done });
    }
  }
  return [...found.values()];
}

/** Without a seed the account is new: nothing until `ent_start`. */
export function createFakeRest(seed: Partial<Tables> = {}) {
  const tables: Tables = {
    ent_settings: [],
    ent_exercises: [],
    ent_sessions: [],
    ent_session_items: [],
    ent_week: [],
    ent_workouts: [],
    ent_cardio: [],
    ent_steps: [],
    ent_body_weight: [],
    ...structuredClone(seed),
  };
  const calls: { name: string; args: Row }[] = [];
  const failures = new Map<string, Failure>();
  const lost = new Set<string>();
  const held = new Map<string, (() => void)[]>();
  let down = false;

  function checkName(rows: Row[], id: unknown, name: string) {
    if (rows.some((row) => row.id !== id && row.archived_at === null && nameOf(row) === name)) {
      throw { code: '23505', message: 'duplicate key value violates unique constraint "ent_exercises_name"' };
    }
  }

  const itemsOf = (session: unknown) =>
    tables.ent_session_items.filter((item) => item.session_id === session).sort(byPosition).map(itemJson);
  const inActiveSession = (exercise: unknown) =>
    tables.ent_sessions.some(
      (s) => s.archived_at === null && itemsOf(s.id).some((item) => item.exercise_id === exercise),
    );

  const finished = () => tables.ent_workouts.filter(w=>w.finished_at && !w.discarded);
  function page(rows:Row[], args:Row) {
    const sorted = rows.sort((a,b)=>latestFirst(a,b) || String(b.id).localeCompare(String(a.id)));
    return sorted.filter(r=>!args.p_before || String(r.started_at)<String(args.p_before) ||
      (r.started_at===args.p_before && String(r.id)<String(args.p_before_id))).slice(0,Number(args.p_limit));
  }
  /** What a function returns; nothing for those that return void. */
  const functions: Record<string, (args: Row) => unknown> = {
    ent_history: args=>page(finished(),args),
    ent_consistency: ()=>finished(),
    ent_cardio_history: args=>page(tables.ent_cardio.filter(c=>!c.deleted),args),
    ent_steps_history: args=>tables.ent_steps.filter(s=>!args.p_before || String(s.date)<String(args.p_before))
      .sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,Number(args.p_limit)),
    ent_exercise_history: args=>finished().sort(latestFirst).reverse().flatMap(w=>{
      const exercises = exercisesOf(w).filter(e=>e.exercise_id===args.p_exercise_id && e.done.length);
      return [...new Set(exercises.map(e=>e.measure))].map(measure=>({
        id:w.id,date:w.date,started_at:w.started_at,measure,
        done:exercises.filter(e=>e.measure===measure).flatMap(e=>e.done)
      }));
    }),
    ent_load() {
      const [settings] = tables.ent_settings;
      return structuredClone({
        settings: settings
          ? {
              unit: settings.unit,
              rest_seconds: settings.rest_seconds,
              bar_lb: settings.bar_lb ?? 45,
              bar_kg: settings.bar_kg ?? 20,
              plates_lb: settings.plates_lb ?? [45, 35, 25, 10, 5, 2.5],
              plates_kg: settings.plates_kg ?? [25, 20, 15, 10, 5, 2.5, 1.25],
            }
          : null,
        exercises: [...tables.ent_exercises].sort(byName).map(exerciseJson),
        sessions: tables.ent_sessions
          .filter((s) => s.archived_at === null)
          .sort(byName)
          .map((s) => ({ id: s.id, name: s.name, optional: s.optional, revision: revisionOf(s), items: itemsOf(s.id) })),
        week: tables.ent_week.map(({ weekday, session_id }) => ({ weekday, session_id })),
        bests:finished().flatMap(w=>exercisesOf(w).flatMap(e=>e.done.map(({weight,unit,reps})=>({
          exercise_id:e.exercise_id,measure:e.measure,weight,unit,reps
        })))),
        open_workouts: tables.ent_workouts.filter((w) => !w.finished_at && !w.discarded).sort(latestFirst),
        last_times: lastTimes(tables.ent_workouts),
        recent_workouts: recentWorkouts(tables.ent_workouts),
        cardio: tables.ent_cardio
          .filter((c) => !c.deleted)
          .sort(latestFirst)
          .slice(0, 20),
        body_weight: tables.ent_body_weight,
        last_export: settings?.last_export ?? null,
        weeks: [...new Set(finished().map((w) => mondayOf(String(w.date))))].map((week) => ({
          week,
          deload: finished().some((w) => !!w.deload && mondayOf(String(w.date)) === week),
        })),
        steps: tables.ent_steps.map(({ date, steps, version }) => ({ date, steps, version })),
      });
    },
    ent_save_workout(args) {
      const workout = args.p_workout as Row;
      if (!args.p_device || !args.p_op || !workout.id) throw refusal('missing_value');
      const found = tables.ent_workouts.find((row) => row.id === workout.id);
      if (found?.op === args.p_op) return 'saved';
      if (found && !(args.p_known as unknown[] | null)?.includes(found.op)) {
        throw refusal(found.device !== args.p_device ? 'other_device' : 'out_of_date');
      }
      requireKeys(workout, ['session_id', 'finished_at', 'feeling', 'exercises', 'week_plan']);
      const exercises = exercisesOf(workout);
      exercises.forEach((e) => requireKeys(e, ['checked_at']));
      exercises.forEach((e) => e.done.forEach((set) => requireKeys(set, ['weight', 'rir'])));
      if (exercises.length > 30 || exercises.some((e) => e.done.length > 20)) throw refusal('too_many_items');
      if (workout.session_id && !tables.ent_sessions.some((s) => s.id === workout.session_id)) throw refusal('not_found');
      if (exercises.some((e) => !tables.ent_exercises.some((x) => x.id === e.exercise_id))) throw refusal('not_found');
      const row = { ...workout, deload: workout.deload ?? found?.deload ?? false, device: args.p_device, op: args.p_op };
      tables.ent_workouts = [...tables.ent_workouts.filter((w) => w !== found), row];
      return 'saved';
    },
    ent_save_cardio(args) {
      const entry = args.p_cardio as Row;
      if (!args.p_op || !entry.id) throw refusal('missing_value');
      const found = tables.ent_cardio.find((row) => row.id === entry.id);
      if (found?.op === args.p_op) return 'saved';
      if (found && !(args.p_known as unknown[] | null)?.includes(found.op)) throw refusal('out_of_date');
      tables.ent_cardio = [...tables.ent_cardio.filter((c) => c !== found), { ...entry, op: args.p_op }];
      return 'saved';
    },
    ent_save_steps({ p_date, p_version, p_steps }) {
      if (!p_date || !p_version || p_steps === null) throw refusal('missing_value');
      const found = tables.ent_steps.find((row) => row.date === p_date);
      if (found && Number(found.version) >= Number(p_version)) return 'older';
      tables.ent_steps = [...tables.ent_steps.filter((s) => s !== found), { date: p_date, version: p_version, steps: p_steps }];
      return 'saved';
    },
    ent_save_body_weight({ p_date, p_version, p_weight, p_unit }) {
      if (!p_date || !p_version || !p_unit) throw refusal('missing_value');
      const found = tables.ent_body_weight.find((row) => row.date === p_date);
      if (found && Number(found.version) >= Number(p_version)) return 'older';
      const row = { date: p_date, version: p_version, weight: p_weight, unit: p_unit };
      tables.ent_body_weight = [...tables.ent_body_weight.filter((d) => d !== found), row];
      return 'saved';
    },
    ent_sets_since: ({ p_from }) =>
      finished()
        .filter((w) => String(w.date) >= String(p_from))
        .flatMap((w) =>
          exercisesOf(w)
            .filter((e) => e.done.length)
            .map((e) => ({ id: w.id, date: w.date, exercise_id: e.exercise_id, sets: e.done.length })),
        ),
    ent_export: () => ({ format: 'mi-entreno', version: 1, tables: structuredClone(tables) }),
    ent_note_export() {
      Object.assign(tables.ent_settings[0]!, { last_export: new Date().toISOString() });
    },
    ent_save_plates({ p_unit, p_bar, p_plates }) {
      const [settings] = tables.ent_settings;
      if (!settings) throw refusal('not_found');
      Object.assign(settings, { [`bar_${p_unit}`]: p_bar, [`plates_${p_unit}`]: p_plates });
    },
    ent_start() {
      if (tables.ent_settings.length) return;
      tables.ent_settings.push({ unit: 'lb', rest_seconds: 90 });
      tables.ent_exercises.push(...STARTING());
    },
    ent_save_settings(args) {
      if (!tables.ent_settings.length) throw { code: 'P0001', message: 'not_found' };
      tables.ent_settings = [{ ...tables.ent_settings[0], unit: args.p_unit, rest_seconds: args.p_rest_seconds }];
    },
    ent_save_exercise(args) {
      const rows = tables.ent_exercises;
      const changes = {
        name: String(args.p_name).trim(),
        muscle: args.p_muscle,
        equipment: args.p_equipment,
        measure: args.p_measure,
        per_side: args.p_per_side,
        is_basic: args.p_is_basic,
        note: args.p_note,
      };
      checkName(rows, args.p_id, changes.name.toLowerCase());
      const found = rows.find((row) => row.id === args.p_id);
      if (found && found.measure !== args.p_measure && inActiveSession(found.id)) {
        throw { code: 'P0001', message: 'measure_in_use' };
      }
      if (found) Object.assign(found, changes);
      else rows.push({ id: args.p_id, ...changes, custom: true, archived_at: null });
    },
    ent_archive_exercise(args) {
      const found = tables.ent_exercises.find((row) => row.id === args.p_id);
      if (!found) throw { code: 'P0001', message: 'not_found' };
      if (!args.p_archived) checkName(tables.ent_exercises, found.id, nameOf(found));
      found.archived_at = args.p_archived ? '2027-01-01T00:00:00Z' : null;
    },
    ent_save_session(args) {
      const items = args.p_items as Row[];
      const revision = args.p_revision as number;
      const found = tables.ent_sessions.find((row) => row.id === args.p_id);
      if (found ? found.archived_at !== null : revision !== 0) throw { code: 'P0001', message: 'not_found' };
      if (items.length > 20) throw { code: 'P0001', message: 'too_many_items' };
      const name = String(args.p_name).trim();
      if (found) {
        const stored = JSON.stringify([found.name, found.optional, itemsOf(found.id)]);
        if (stored === JSON.stringify([name, args.p_optional, items.map(itemJson)])) return revisionOf(found);
        if (revision !== revisionOf(found)) throw { code: 'P0001', message: 'conflict' };
      }
      if (tables.ent_sessions.some((r) => r.id !== args.p_id && r.archived_at === null && nameOf(r) === name.toLowerCase())) {
        throw { code: '23505', message: 'duplicate key value violates unique constraint "ent_sessions_user_id_lower_idx"' };
      }
      const next = found ? revisionOf(found) + 1 : 1;
      if (found) Object.assign(found, { name, optional: args.p_optional, revision: next });
      else tables.ent_sessions.push({ id: args.p_id, name, optional: args.p_optional, revision: next, archived_at: null });
      tables.ent_session_items = [
        ...tables.ent_session_items.filter((item) => item.session_id !== args.p_id),
        ...items.map((item, index) => ({ ...item, session_id: args.p_id, position: index + 1 })),
      ];
      return next;
    },
    ent_archive_session(args) {
      const found = tables.ent_sessions.find((row) => row.id === args.p_id);
      if (!found) throw { code: 'P0001', message: 'not_found' };
      found.archived_at = '2027-01-01T00:00:00Z';
      tables.ent_week = tables.ent_week.filter((day) => day.session_id !== args.p_id);
    },
    ent_set_day(args) {
      if (args.p_session_id && !tables.ent_sessions.some((r) => r.id === args.p_session_id && r.archived_at === null)) {
        throw { code: 'P0001', message: 'not_found' };
      }
      tables.ent_week = tables.ent_week.filter((day) => day.weekday !== args.p_weekday);
      if (args.p_session_id) tables.ent_week.push({ weekday: args.p_weekday, session_id: args.p_session_id });
    },
  };

  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const name = url.pathname.split('/').at(-1)!;
    const args = init?.body ? (JSON.parse(String(init.body)) as Row) : {};
    if (down) throw new TypeError('Failed to fetch');
    calls.push({ name, args });
    const waiting = held.get(name);
    if (waiting) await new Promise<void>((resolve) => waiting.push(resolve));
    const failure = failures.get(name);
    if (failure) {
      failures.delete(name);
      return json(failure, 400);
    }
    let result: unknown;
    try {
      const run = url.pathname.includes('/rpc/') ? functions[name] : undefined;
      if (!run) throw { code: 'PGRST202', message: `no function ${name}` };
      result = run(args);
    } catch (error) {
      return json(error, 400);
    }
    if (lost.delete(name)) throw new TypeError('Failed to fetch');
    return result === undefined ? new Response(null, { status: 204 }) : json(result);
  };

  // With its own token source the client keeps no session of its own.
  const supabase = createClient('http://localhost:54321', 'test-key', {
    accessToken: async () => 'test-token',
    global: { fetch },
  });
  const client: DataClient = { rpc: supabase.rpc.bind(supabase) };

  return {
    client,
    fetch,
    tables,
    calls,
    names: (from = 0) => calls.slice(from).map((call) => call.name),
    /** The next request of this name is refused, and nothing changes. */
    fail(name: string, failure: Failure = { code: 'XX000', message: 'boom' }) {
      failures.set(name, failure);
    },
    /** While false no request reaches the server. */
    network(up: boolean) {
      down = !up;
    },
    /** The next change of this name is saved, but its answer never arrives. */
    lose(name: string) {
      lost.add(name);
    },
    /** Requests of this name wait until released. */
    hold(name: string) {
      const waiting: (() => void)[] = [];
      held.set(name, waiting);
      return {
        waiting: () => waiting.length,
        release() {
          held.delete(name);
          waiting.splice(0).forEach((resolve) => resolve());
        },
      };
    },
  };
}
