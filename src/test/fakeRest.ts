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

/** Without a seed the account is new: nothing until `ent_start`. */
export function createFakeRest(seed: Partial<Tables> = {}) {
  const tables: Tables = {
    ent_settings: [],
    ent_exercises: [],
    ent_sessions: [],
    ent_session_items: [],
    ent_week: [],
    ...structuredClone(seed),
  };
  const calls: { name: string; args: Row }[] = [];
  const failures = new Map<string, Failure>();
  const lost = new Set<string>();
  const held = new Map<string, (() => void)[]>();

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

  /** What a function returns; nothing for those that return void. */
  const functions: Record<string, (args: Row) => unknown> = {
    ent_load() {
      const [settings] = tables.ent_settings;
      return {
        settings: settings ? { unit: settings.unit, rest_seconds: settings.rest_seconds } : null,
        exercises: [...tables.ent_exercises].sort(byName).map(exerciseJson),
        sessions: tables.ent_sessions
          .filter((s) => s.archived_at === null)
          .sort(byName)
          .map((s) => ({ id: s.id, name: s.name, optional: s.optional, revision: revisionOf(s), items: itemsOf(s.id) })),
        week: tables.ent_week.map(({ weekday, session_id }) => ({ weekday, session_id })),
      };
    },
    ent_start() {
      if (tables.ent_settings.length) return;
      tables.ent_settings.push({ unit: 'lb', rest_seconds: 90 });
      tables.ent_exercises.push(...STARTING());
    },
    ent_save_settings(args) {
      if (!tables.ent_settings.length) throw { code: 'P0001', message: 'not_found' };
      tables.ent_settings = [{ unit: args.p_unit, rest_seconds: args.p_rest_seconds }];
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
