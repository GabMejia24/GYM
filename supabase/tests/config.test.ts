import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { fails, insert, run, useDb, USER_A, USER_B } from './helpers';

const context = useDb(async (db) => {
  await db.query('insert into auth.users (id) values ($1), ($2)', [USER_A, USER_B]);
});
const a = { user: USER_A };

const SAVE_EXERCISE = 'select public.ent_save_exercise($1, $2, $3, $4, $5, $6, $7, $8)';
const SAVE_SESSION = 'select public.ent_save_session($1, $2, $3, $4, $5) as revision';

interface Exercise {
  id: string | null;
  name: string;
  muscle: string;
  equipment: string;
  measure: string;
  perSide: boolean;
  basic: boolean;
  note: string;
}

const exerciseParams = (over: Partial<Exercise> = {}) => {
  const v: Exercise = {
    id: randomUUID(),
    name: 'Remo con barra',
    muscle: 'back',
    equipment: 'barbell',
    measure: 'reps',
    perSide: false,
    basic: false,
    note: '',
    ...over,
  };
  return [v.id, v.name, v.muscle, v.equipment, v.measure, v.perSide, v.basic, v.note];
};

async function saveExercise(db: PGlite, over: Partial<Exercise> = {}): Promise<string> {
  const params = exerciseParams(over);
  await run(db, a, SAVE_EXERCISE, params);
  return params[0] as string;
}

const refusesExercise = (db: PGlite, over: Partial<Exercise>, code: string, message: string) =>
  fails(db, a, SAVE_EXERCISE, exerciseParams(over), code, message);

interface Item {
  id: string;
  exercise_id: string;
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number | null;
}

const item = (exercise: string, over: Partial<Item> = {}): Item => ({
  id: randomUUID(),
  exercise_id: exercise,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  ...over,
});

interface Session {
  id: string | null;
  revision: number | null;
  name: string;
  optional: boolean;
  items: unknown;
}

const sessionParams = (over: Partial<Session> = {}) => {
  const v: Session = { id: randomUUID(), revision: 0, name: 'Empuje', optional: false, items: [], ...over };
  return [v.id, v.revision, v.name, v.optional, v.items === null ? null : JSON.stringify(v.items)];
};

/** As a client that has read the session would send it: with its current revision. */
async function upToDate(db: PGlite, over: Partial<Session>): Promise<Partial<Session>> {
  if (over.revision !== undefined || !over.id) return over;
  const [found] = await all<{ revision: number }>(db, 'select revision from public.ent_sessions where id = $1', [over.id]);
  return { ...over, revision: found?.revision ?? 0 };
}

/** Saves and answers the revision the session is left at. */
async function savedRevision(db: PGlite, over: Partial<Session>): Promise<number> {
  const { rows } = await run<{ revision: number }>(db, a, SAVE_SESSION, sessionParams(over));
  return rows[0]!.revision;
}

async function saveSession(db: PGlite, over: Partial<Session> = {}): Promise<string> {
  const params = sessionParams(await upToDate(db, over));
  await run(db, a, SAVE_SESSION, params);
  return params[0] as string;
}

const refusesSession = async (db: PGlite, over: Partial<Session>, message: string, code = 'P0001') =>
  fails(db, a, SAVE_SESSION, sessionParams(await upToDate(db, over)), code, message);

const archiveExercise = (db: PGlite, id: string, archived = true) =>
  run(db, a, 'select public.ent_archive_exercise($1, $2)', [id, archived]);
const archiveSession = (db: PGlite, id: string) => run(db, a, 'select public.ent_archive_session($1)', [id]);
const setDay = (db: PGlite, weekday: number, session: string | null) =>
  run(db, a, 'select public.ent_set_day($1, $2)', [weekday, session]);

async function all<R = Record<string, unknown>>(db: PGlite, sql: string, params: unknown[] = []): Promise<R[]> {
  return (await db.query<R>(sql, params)).rows;
}

const itemsOf = (db: PGlite, session: string) =>
  all(
    db,
    `select id, exercise_id, position, sets, reps_min, reps_max, rest_seconds
       from public.ent_session_items where session_id = $1 order by position`,
    [session],
  );

const stored = (...items: Item[]) => items.map((it, i) => ({ ...it, position: i + 1 }));

const week = (db: PGlite) => all(db, 'select weekday, session_id from public.ent_week order by weekday');

/** Two exercises of A. */
const two = async (db: PGlite) => [await saveExercise(db), await saveExercise(db, { name: 'Sentadilla' })] as const;

describe('settings', () => {
  it('are not created by saving them: only the start does', async () => {
    const { db } = context();
    await fails(db, a, "select public.ent_save_settings('kg', 120)", [], 'P0001', 'not_found');
    expect(await all(db, 'select user_id from public.ent_settings')).toEqual([]);
  });

  it('are changed once the account has started', async () => {
    const { db } = context();
    const settings = () => all(db, 'select user_id, unit, rest_seconds from public.ent_settings');
    await run(db, a, 'select public.ent_start()');
    await run(db, a, "select public.ent_save_settings('kg', 120)");
    expect(await settings()).toEqual([{ user_id: USER_A, unit: 'kg', rest_seconds: 120 }]);
    await run(db, a, "select public.ent_save_settings('lb', 0)");
    expect(await settings()).toEqual([{ user_id: USER_A, unit: 'lb', rest_seconds: 0 }]);
  });
});

describe('exercises', () => {
  it('creates an exercise once when the same save arrives twice', async () => {
    const { db } = context();
    const id = await saveExercise(db);
    await saveExercise(db, { id });
    expect(await all(db, 'select id, user_id, custom from public.ent_exercises')).toEqual([
      { id, user_id: USER_A, custom: true },
    ]);
  });

  it('refuses a name that only differs in case or outer spaces', async () => {
    const { db } = context();
    await saveExercise(db);
    await refusesExercise(db, { name: 'remo con barra ' }, '23505', 'unique');
  });

  it('strips every outer whitespace from the name, not only spaces', async () => {
    const { db } = context();
    await saveExercise(db, { name: '\t Remo \r\n' });
    expect(await all(db, 'select name from public.ent_exercises')).toEqual([{ name: 'Remo' }]);
    await refusesExercise(db, { name: 'Remo\t' }, '23505', 'unique');
    await saveSession(db, { name: '\nEmpuje\t' });
    expect(await all(db, 'select name from public.ent_sessions')).toEqual([{ name: 'Empuje' }]);
    await refusesSession(db, { name: 'Empuje\n' }, 'unique', '23505');
  });

  it('allows the name of an archived exercise again', async () => {
    const { db } = context();
    const old = await saveExercise(db);
    await archiveExercise(db, old);
    await saveExercise(db);
    // The old one cannot come back while the name is taken.
    await fails(db, a, 'select public.ent_archive_exercise($1, false)', [old], '23505', 'unique');
  });

  it('edits every field and stores the name without outer spaces', async () => {
    const { db } = context();
    const id = await saveExercise(db, { name: '  Plancha  ' });
    const read = () =>
      all(db, 'select name, muscle, equipment, measure, per_side, is_basic, note from public.ent_exercises');
    expect(await read()).toMatchObject([{ name: 'Plancha' }]);
    await saveExercise(db, {
      id,
      name: ' Plancha lateral ',
      muscle: 'abs',
      equipment: 'bodyweight',
      measure: 'seconds',
      perSide: true,
      basic: true,
      note: 'Nota',
    });
    expect(await read()).toEqual([
      {
        name: 'Plancha lateral',
        muscle: 'abs',
        equipment: 'bodyweight',
        measure: 'seconds',
        per_side: true,
        is_basic: true,
        note: 'Nota',
      },
    ]);
  });

  it('edits an exercise that is not custom without changing that', async () => {
    const { db } = context();
    const id = randomUUID();
    await insert(db, 'ent_exercises', {
      id,
      user_id: USER_A,
      name: 'Press',
      muscle: 'chest',
      equipment: 'barbell',
      custom: false,
    });
    await saveExercise(db, { id, name: 'Press plano' });
    expect(await all(db, 'select name, custom from public.ent_exercises')).toEqual([
      { name: 'Press plano', custom: false },
    ]);
  });

  it('refuses to edit an archived exercise', async () => {
    const { db } = context();
    const id = await saveExercise(db);
    await archiveExercise(db, id);
    await refusesExercise(db, { id, name: 'Otro' }, 'P0001', 'not_found');
  });

  it('refuses to archive an exercise in an active session', async () => {
    const { db } = context();
    const id = await saveExercise(db);
    await saveSession(db, { items: [item(id)] });
    await fails(db, a, 'select public.ent_archive_exercise($1, true)', [id], 'P0001', 'exercise_in_use');
  });

  it('archives it once the session no longer has it', async () => {
    const { db } = context();
    const id = await saveExercise(db);
    const session = await saveSession(db, { items: [item(id)] });
    await saveSession(db, { id: session, items: [] });
    await archiveExercise(db, id);
    // A repeated send changes nothing.
    await archiveExercise(db, id);
    expect(await all(db, 'select archived_at is not null as archived from public.ent_exercises')).toEqual([
      { archived: true },
    ]);
    await archiveExercise(db, id, false);
    expect(await all(db, 'select archived_at from public.ent_exercises')).toEqual([{ archived_at: null }]);
  });

  it('archives an exercise that only an archived session has', async () => {
    const { db } = context();
    const id = await saveExercise(db);
    await archiveSession(db, await saveSession(db, { items: [item(id)] }));
    await archiveExercise(db, id);
  });
});

describe('sessions', () => {
  it('replaces the whole list and keeps its order', async () => {
    const { db } = context();
    const [row, squat] = await two(db);
    const session = await saveSession(db, { items: [item(row)] });
    const items = [item(squat, { sets: 5 }), item(row, { reps_min: 6, reps_max: 6 })];
    await saveSession(db, { id: session, name: ' Pierna ', items });
    expect(await itemsOf(db, session)).toEqual(stored(...items));
    expect(await all(db, 'select name, optional from public.ent_sessions')).toEqual([
      { name: 'Pierna', optional: false },
    ]);
  });

  it('keeps one copy when the same save arrives twice', async () => {
    const { db } = context();
    const [row, squat] = await two(db);
    const items = [item(row), item(squat)];
    const id = await saveSession(db, { items });
    await saveSession(db, { id, items });
    expect(await all(db, 'select id from public.ent_sessions')).toEqual([{ id }]);
    expect(await itemsOf(db, id)).toEqual(stored(...items));
  });

  it('reorders items and swaps their exercises', async () => {
    const { db } = context();
    const [row, squat] = await two(db);
    const first = item(row);
    const second = item(squat);
    const id = await saveSession(db, { items: [first, second] });
    await saveSession(db, { id, items: [second, first] });
    expect(await itemsOf(db, id)).toEqual(stored(second, first));
    const swapped = [
      { ...first, exercise_id: squat },
      { ...second, exercise_id: row },
    ];
    await saveSession(db, { id, items: swapped });
    expect(await itemsOf(db, id)).toEqual(stored(...swapped));
  });

  it('keeps the old list when one item is wrong', async () => {
    const { db } = context();
    const [row, squat] = await two(db);
    const items = [item(row)];
    const id = await saveSession(db, { items });
    await refusesSession(
      db,
      { id, name: 'Otra', items: [item(squat), item(row, { sets: 11 })] },
      'ent_session_items_sets_check',
      '23514',
    );
    expect(await itemsOf(db, id)).toEqual(stored(...items));
    expect(await all(db, 'select name from public.ent_sessions')).toEqual([{ name: 'Empuje' }]);
  });

  it('refuses more than 20 items', async () => {
    const { db } = context();
    const items: Item[] = [];
    for (let i = 0; i < 21; i++) items.push(item(await saveExercise(db, { name: `Ejercicio ${i}` })));
    await refusesSession(db, { items }, 'too_many_items');
    await saveSession(db, { items: items.slice(1) });
  });

  it('refuses the same exercise or the same item twice', async () => {
    const { db } = context();
    const [row, squat] = await two(db);
    await refusesSession(db, { items: [item(row), item(row)] }, 'duplicate_item');
    const one = item(row);
    await refusesSession(db, { items: [one, { ...item(squat), id: one.id }] }, 'duplicate_item');
  });

  it('answers not_found for an item id of another session', async () => {
    const { db } = context();
    const id = await saveExercise(db);
    const one = item(id);
    const first = await saveSession(db, { items: [one] });
    await refusesSession(db, { name: 'Otra', items: [one] }, 'not_found');
    expect(await itemsOf(db, first)).toEqual(stored(one));
  });

  it('answers not_found for an exercise that is archived or does not exist', async () => {
    const { db } = context();
    const id = await saveExercise(db);
    await archiveExercise(db, id);
    await refusesSession(db, { items: [item(id)] }, 'not_found');
    await refusesSession(db, { items: [item(randomUUID())] }, 'not_found');
  });

  it('refuses a name that only differs in case or outer spaces, and frees it when archived', async () => {
    const { db } = context();
    const id = await saveSession(db);
    await refusesSession(db, { name: ' EMPUJE ' }, 'unique', '23505');
    await archiveSession(db, id);
    await saveSession(db);
  });

  it('refuses to save an archived session', async () => {
    const { db } = context();
    const id = await saveSession(db);
    await archiveSession(db, id);
    await refusesSession(db, { id }, 'not_found');
  });

  it('keeps a null rest as null', async () => {
    const { db } = context();
    const exercise = await saveExercise(db);
    const one = item(exercise, { rest_seconds: null });
    const id = await saveSession(db, { items: [one] });
    expect(await itemsOf(db, id)).toEqual(stored(one));
  });

  it('keeps meters, per side and optional', async () => {
    const { db } = context();
    const walk = await saveExercise(db, { name: 'Paseo del granjero', measure: 'meters', perSide: true });
    const one = item(walk, { reps_min: 20, reps_max: 40 });
    const id = await saveSession(db, { optional: true, items: [one] });
    expect(await all(db, 'select measure, per_side from public.ent_exercises')).toEqual([
      { measure: 'meters', per_side: true },
    ]);
    expect(await all(db, 'select optional from public.ent_sessions')).toEqual([{ optional: true }]);
    expect(await itemsOf(db, id)).toEqual(stored(one));
    await saveSession(db, { id, optional: false, items: [one] });
    expect(await all(db, 'select optional from public.ent_sessions')).toEqual([{ optional: false }]);
  });
});

describe('the week', () => {
  it('lets one session be on two days and frees both when archived', async () => {
    const { db } = context();
    const push = await saveSession(db);
    const legs = await saveSession(db, { name: 'Pierna' });
    await setDay(db, 1, push);
    await setDay(db, 4, push);
    await setDay(db, 2, legs);
    expect(await week(db)).toEqual([
      { weekday: 1, session_id: push },
      { weekday: 2, session_id: legs },
      { weekday: 4, session_id: push },
    ]);
    await archiveSession(db, push);
    await archiveSession(db, push);
    expect(await week(db)).toEqual([{ weekday: 2, session_id: legs }]);
  });

  it('replaces the session of a day', async () => {
    const { db } = context();
    const push = await saveSession(db);
    const legs = await saveSession(db, { name: 'Pierna' });
    await setDay(db, 7, push);
    await setDay(db, 7, legs);
    expect(await week(db)).toEqual([{ weekday: 7, session_id: legs }]);
  });

  it('sets a day to rest with null', async () => {
    const { db } = context();
    const id = await saveSession(db);
    await setDay(db, 1, id);
    await setDay(db, 1, null);
    await setDay(db, 1, null);
    expect(await week(db)).toEqual([]);
  });

  it('refuses a weekday outside 1 to 7, with a session or with rest', async () => {
    const { db } = context();
    const id = await saveSession(db);
    for (const weekday of [0, 8, 9]) {
      for (const session of [id, null]) {
        await fails(db, a, 'select public.ent_set_day($1, $2)', [weekday, session], '23514', 'invalid_weekday');
      }
    }
  });

  it('refuses an archived session on a day', async () => {
    const { db } = context();
    const id = await saveSession(db);
    await archiveSession(db, id);
    await fails(db, a, 'select public.ent_set_day(1, $1)', [id], 'P0001', 'not_found');
  });
});

describe('values that are not there', () => {
  it('are refused instead of erasing or skipping something', async () => {
    const { db } = context();
    const exercise = await saveExercise(db);
    const items = [item(exercise)];
    const session = await saveSession(db, { items });
    await setDay(db, 1, session);
    const missing = (sql: string, params: unknown[]) => fails(db, a, sql, params, 'P0001', 'missing_value');

    await missing(SAVE_EXERCISE, exerciseParams({ id: null }));
    await missing('select public.ent_archive_exercise($1, null)', [exercise]);
    await missing(SAVE_SESSION, sessionParams({ id: null }));
    for (const list of [null, {}, [null], [{ ...items[0], id: null }], [{ ...items[0], exercise_id: null }]]) {
      await missing(SAVE_SESSION, sessionParams({ id: session, items: list }));
    }
    await missing('select public.ent_set_day(null, $1)', [session]);
    await missing('select public.ent_set_day(null, null)', []);

    expect(await itemsOf(db, session)).toEqual(stored(...items));
    expect(await week(db)).toEqual([{ weekday: 1, session_id: session }]);
  });
});

describe('session revisions', () => {
  /** A session with two items, the second with its own rest, at revision 1. */
  async function seeded(db: PGlite) {
    const [row, squat] = await two(db);
    const items = [item(row, { rest_seconds: null }), item(squat)];
    const id = randomUUID();
    await savedRevision(db, { id, revision: 0, items });
    return { id, items, row, squat };
  }

  /** Where every row of the session is: a write, even of the same values, moves it. */
  const places = async (db: PGlite, id: string) => [
    await all(db, 'select ctid::text, revision from public.ent_sessions where id = $1', [id]),
    await all(db, 'select ctid::text from public.ent_session_items where session_id = $1 order by position', [id]),
  ];

  it('starts at 1 and goes up with every change', async () => {
    const { db } = context();
    const id = randomUUID();
    expect(await savedRevision(db, { id, revision: 0 })).toBe(1);
    expect(await savedRevision(db, { id, revision: 1, name: 'Pierna' })).toBe(2);
    expect(await savedRevision(db, { id, revision: 2, name: 'Pierna', optional: true })).toBe(3);
  });

  it.each([0, 1, 7])('answers a repeat of what is stored without writing, sent with revision %i', async (revision) => {
    const { db } = context();
    const { id, items } = await seeded(db);
    await savedRevision(db, { id, revision: 1, name: 'Pierna', items });
    const before = await places(db, id);
    expect(await savedRevision(db, { id, revision, name: ' Pierna\t', items })).toBe(2);
    expect(await places(db, id)).toEqual(before);
  });

  it.each<[string, (items: Item[]) => Partial<Session>]>([
    ['another name', (items) => ({ name: 'EMPUJE', items })],
    ['optional', (items) => ({ optional: true, items })],
    ['another order', (items) => ({ items: [items[1]!, items[0]!] })],
    ['an item less', (items) => ({ items: [items[0]!] })],
    ['another item id', (items) => ({ items: [{ ...items[0]!, id: randomUUID() }, items[1]!] })],
    ['other sets', (items) => ({ items: [{ ...items[0]!, sets: 4 }, items[1]!] })],
    ['another minimum', (items) => ({ items: [{ ...items[0]!, reps_min: 9 }, items[1]!] })],
    ['another maximum', (items) => ({ items: [{ ...items[0]!, reps_max: 13 }, items[1]!] })],
    ['a rest instead of the usual one', (items) => ({ items: [{ ...items[0]!, rest_seconds: 0 }, items[1]!] })],
    ['the usual rest instead of its own', (items) => ({ items: [items[0]!, { ...items[1]!, rest_seconds: null }] })],
  ])('refuses %s from a stale revision, and from a repeated creation', async (_, change) => {
    const { db } = context();
    const { id, items } = await seeded(db);
    await savedRevision(db, { id, revision: 1, name: 'Empuje', items: [items[0]!, items[1]!], optional: false });
    await savedRevision(db, { id, revision: 1, name: 'Empuje dos', items });
    await savedRevision(db, { id, revision: 2, name: 'Empuje', items });
    const before = await places(db, id);
    for (const revision of [0, 2, 4]) {
      await fails(db, a, SAVE_SESSION, sessionParams({ id, revision, ...change(items) }), 'P0001', 'conflict');
    }
    expect(await places(db, id)).toEqual(before);
    // With the current revision it goes through.
    expect(await savedRevision(db, { id, revision: 3, ...change(items) })).toBe(4);
  });

  it('refuses another exercise from a stale revision', async () => {
    const { db } = context();
    const { id, items, row, squat } = await seeded(db);
    const swapped = [
      { ...items[0]!, exercise_id: squat },
      { ...items[1]!, exercise_id: row },
    ];
    await fails(db, a, SAVE_SESSION, sessionParams({ id, revision: 0, items: swapped }), 'P0001', 'conflict');
    expect(await itemsOf(db, id)).toEqual(stored(...items));
  });

  it('creates a session only when told it is new', async () => {
    const { db } = context();
    for (const revision of [1, -1]) await refusesSession(db, { revision }, 'not_found');
    expect(await all(db, 'select id from public.ent_sessions')).toEqual([]);
  });

  it('answers not_found for an archived session, even with what it holds', async () => {
    const { db } = context();
    const { id, items } = await seeded(db);
    await archiveSession(db, id);
    for (const revision of [0, 1]) await refusesSession(db, { id, revision, items }, 'not_found');
  });

  it('refuses a missing revision', async () => {
    const { db } = context();
    await refusesSession(db, { revision: null }, 'missing_value');
  });
});

/** What ent_load answers to an account that has not started. */
const NOT_STARTED = {
  settings: null,
  exercises: [],
  sessions: [],
  week: [],
  open_workouts: [],
  last_times: [],
  bests: [],
  recent_workouts: [],
  cardio: [],
  steps: [],
  weeks: [],
  body_weight: [],
  last_export: null,
};

describe('loading', () => {
  interface Snapshot {
    settings: unknown;
    exercises: { id: string; name: string; archived: boolean }[];
    sessions: unknown[];
    week: unknown[];
  }
  const load = async (db: PGlite, user = USER_A) =>
    (await run<{ data: Snapshot }>(db, { user }, 'select public.ent_load() as data')).rows[0]!.data;

  it('has null settings and empty lists for an account that has not started', async () => {
    const { db } = context();
    expect(await load(db)).toEqual(NOT_STARTED);
  });

  it('returns everything of the account in one answer, and nothing of another', async () => {
    const { db } = context();
    await run(db, a, 'select public.ent_start()');
    await run(db, a, "select public.ent_save_settings('kg', 120)");
    const [first, second, spare] = (await load(db)).exercises.map((e) => e.id);
    await archiveExercise(db, spare!);
    const items = [item(second!, { rest_seconds: null }), item(first!)];
    const push = await saveSession(db, { items });
    const legs = await saveSession(db, { name: 'Abdomen', optional: true });
    await archiveSession(db, await saveSession(db, { name: 'Vieja', items: [item(first!)] }));
    await setDay(db, 4, push);
    await setDay(db, 1, push);

    const data = await load(db);
    expect(data.settings).toEqual({
      unit: 'kg',
      rest_seconds: 120,
      bar_lb: 45,
      bar_kg: 20,
      plates_lb: [45, 35, 25, 10, 5, 2.5],
      plates_kg: [25, 20, 15, 10, 5, 2.5, 1.25],
    });
    expect(data.exercises).toHaveLength(49);
    expect(data.exercises.filter((e) => e.archived).map((e) => e.id)).toEqual([spare]);
    expect(data.exercises.find((e) => e.name === 'Plancha')).toEqual({
      id: expect.any(String),
      name: 'Plancha',
      muscle: 'abs',
      equipment: 'bodyweight',
      measure: 'seconds',
      per_side: false,
      is_basic: false,
      note: '',
      custom: false,
      archived: false,
    });
    expect(data.sessions).toEqual([
      { id: legs, name: 'Abdomen', optional: true, revision: 1, items: [] },
      { id: push, name: 'Empuje', optional: false, revision: 1, items },
    ]);
    expect(data.week).toEqual([
      { weekday: 1, session_id: push },
      { weekday: 4, session_id: push },
    ]);
    expect(await load(db, USER_B)).toEqual(NOT_STARTED);
  });
});

describe('the measure of an exercise', () => {
  const measured = (db: PGlite, id: string, measure: string) => saveExercise(db, { id, measure });

  it('stays while a session has the exercise, and the rest can still change', async () => {
    const { db } = context();
    const id = await saveExercise(db);
    await saveSession(db, { items: [item(id)] });
    await refusesExercise(db, { id, measure: 'seconds' }, 'P0001', 'measure_in_use');
    await saveExercise(db, { id, name: 'Remo pesado' });
    expect(await all(db, 'select name, measure from public.ent_exercises')).toEqual([
      { name: 'Remo pesado', measure: 'reps' },
    ]);
  });

  it('can change once no active session has it', async () => {
    const { db } = context();
    const id = await saveExercise(db);
    await measured(db, id, 'seconds');
    const session = await saveSession(db, { items: [item(id)] });
    await archiveSession(db, session);
    await measured(db, id, 'meters');
    expect(await all(db, 'select measure from public.ent_exercises')).toEqual([{ measure: 'meters' }]);
  });
});

describe('a draft with an exercise archived since', () => {
  /** Revision 2 no longer has the squat, which is then archived; the draft of revision 1 still does. */
  async function outdated(db: PGlite) {
    const [row, squat] = await two(db);
    const draft = [item(row), item(squat)];
    const id = await saveSession(db, { items: draft });
    await saveSession(db, { id, items: [draft[0]!] });
    await archiveExercise(db, squat);
    return { id, draft, row };
  }

  it('is a conflict from the old revision', async () => {
    const { db } = context();
    const { id, draft } = await outdated(db);
    await fails(db, a, SAVE_SESSION, sessionParams({ id, revision: 1, items: draft }), 'P0001', 'conflict');
  });

  it('is still not_found from the current one, and nothing is written', async () => {
    const { db } = context();
    const { id, draft } = await outdated(db);
    await refusesSession(db, { id, revision: 2, items: draft }, 'not_found');
    expect(await itemsOf(db, id)).toEqual(stored(draft[0]!));
    expect(await all(db, 'select revision from public.ent_sessions')).toEqual([{ revision: 2 }]);
  });

  it('never takes an exercise of another account', async () => {
    const { db } = context();
    const { id, draft } = await outdated(db);
    const theirs = randomUUID();
    await insert(db, 'ent_exercises', { id: theirs, user_id: USER_B, name: 'Ajeno', muscle: 'back', equipment: 'barbell' });
    await refusesSession(db, { id, revision: 2, items: [item(theirs)] }, 'not_found');
    await refusesSession(db, { items: [item(theirs)], name: 'Otra' }, 'not_found');
    expect(await itemsOf(db, id)).toEqual(stored(draft[0]!));
    expect(await all(db, 'select name, revision from public.ent_sessions')).toEqual([{ name: 'Empuje', revision: 2 }]);
  });
});
