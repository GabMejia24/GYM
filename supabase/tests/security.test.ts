import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { fails, insert, publicTables, run, useDb, USER_A, USER_B } from './helpers';

const TABLES = ['ent_exercises', 'ent_session_items', 'ent_sessions', 'ent_settings', 'ent_week'];

/** The only functions a signed-in user may call, all of them security definer. */
const CALLABLE = [
  'ent_archive_exercise',
  'ent_archive_session',
  'ent_load',
  'ent_save_exercise',
  'ent_save_session',
  'ent_save_settings',
  'ent_set_day',
  'ent_start',
];

interface Owned {
  /** In the session. */
  exercise: string;
  /** In no session. */
  spare: string;
  session: string;
  item: string;
}

/** A row in every table. */
async function seedUser(db: PGlite, user: string): Promise<Owned> {
  await db.query('insert into auth.users (id) values ($1)', [user]);
  const own = { user_id: user };
  const owned: Owned = { exercise: randomUUID(), spare: randomUUID(), session: randomUUID(), item: randomUUID() };
  const exercise = { ...own, muscle: 'back', equipment: 'barbell' };
  await insert(db, 'ent_settings', own);
  await insert(db, 'ent_exercises', { ...exercise, id: owned.exercise, name: 'Remo' });
  await insert(db, 'ent_exercises', { ...exercise, id: owned.spare, name: 'Jalón' });
  await insert(db, 'ent_sessions', { ...own, id: owned.session, name: 'Tirón' });
  await insert(db, 'ent_session_items', {
    ...own,
    id: owned.item,
    session_id: owned.session,
    exercise_id: owned.exercise,
    position: 1,
    sets: 3,
    reps_min: 8,
    reps_max: 12,
  });
  await insert(db, 'ent_week', { ...own, weekday: 1, session_id: owned.session });
  return owned;
}

const context = useDb(async (db) => ({ a: await seedUser(db, USER_A), b: await seedUser(db, USER_B) }));
const a = { user: USER_A };
const b = { user: USER_B };

type Call = (owned: Owned) => [sql: string, params: unknown[]];

const LOAD = 'select public.ent_load()::text as data';

/** One call of each function that writes, over rows of one account. */
const WRITES: Record<string, Call> = {
  ent_start: () => ['select public.ent_start()', []],
  ent_save_settings: () => ["select public.ent_save_settings('kg', 60)", []],
  ent_save_exercise: (o) => [
    "select public.ent_save_exercise($1, 'X', 'back', 'barbell', 'reps', false, false, '')",
    [o.exercise],
  ],
  ent_archive_exercise: (o) => ['select public.ent_archive_exercise($1, true)', [o.spare]],
  ent_save_session: (o) => ["select public.ent_save_session($1, 1, 'X', false, '[]')", [o.session]],
  ent_archive_session: (o) => ['select public.ent_archive_session($1)', [o.session]],
  ent_set_day: (o) => ['select public.ent_set_day(2, $1)', [o.session]],
};

const itemList = (id: string, exercise: string) =>
  JSON.stringify([{ id, exercise_id: exercise, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: null }]);

const PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];

async function tablePrivileges(db: PGlite, role: string, table: string): Promise<string[]> {
  const { rows } = await db.query<{ p: string }>(
    'select p from unnest($1::text[]) p where has_table_privilege($2, $3, p)',
    [`{${PRIVILEGES.join(',')}}`, role, `public.${table}`],
  );
  return rows.map((row) => row.p);
}

async function hasColumnPrivilege(db: PGlite, role: string, table: string, privilege: string): Promise<boolean> {
  const { rows } = await db.query<{ v: boolean }>('select has_any_column_privilege($1, $2, $3) as v', [
    role,
    `public.${table}`,
    privilege,
  ]);
  return rows[0]!.v;
}

async function snapshot(db: PGlite, user: string): Promise<string[]> {
  const out: string[] = [];
  for (const table of TABLES) {
    const { rows } = await db.query<{ r: string }>(
      `select to_jsonb(t)::text as r from public.${table} t where user_id = $1 order by 1`,
      [user],
    );
    out.push(...rows.map((row) => `${table} ${row.r}`));
  }
  return out;
}

const functionNames = async (db: PGlite, condition: string) =>
  (
    await db.query<{ proname: string }>(
      `select proname from pg_proc where pronamespace = 'public'::regnamespace and ${condition} order by 1`,
    )
  ).rows.map((row) => row.proname);

describe('what the migrations add', () => {
  it('is all prefixed ent_', async () => {
    const { db } = context();
    const { rows } = await db.query<{ name: string }>(
      `select relname as name from pg_class where relnamespace = 'public'::regnamespace
       union all select proname from pg_proc where pronamespace = 'public'::regnamespace
       union all select typname from pg_type where typnamespace = 'public'::regnamespace`,
    );
    expect(rows.length).toBeGreaterThan(0);
    // Array types are named after their table with a leading underscore.
    expect(rows.filter((row) => !/^_?ent_/.test(row.name))).toEqual([]);
  });

  it('has only the expected tables and callable functions', async () => {
    const { db } = context();
    expect(await publicTables(db)).toEqual(TABLES);
    expect(await functionNames(db, 'prosecdef')).toEqual(CALLABLE);
    expect(await functionNames(db, "has_function_privilege('authenticated', oid, 'execute')")).toEqual(CALLABLE);
    expect([...Object.keys(WRITES), 'ent_load'].sort()).toEqual(CALLABLE);
    expect(
      await functionNames(
        db,
        `(not coalesce(proconfig @> array['search_path=""'], false) or has_function_privilege('anon', oid, 'execute'))`,
      ),
    ).toEqual([]);
  });
});

describe('every table', () => {
  it('has RLS enabled', async () => {
    const { rows } = await context().db.query(
      `select relname from pg_class
        where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`,
    );
    expect(rows).toEqual([]);
  });

  it('refuses every direct read and write', async () => {
    const { db } = context();
    for (const table of TABLES) {
      const denied = `permission denied for table ${table}`;
      expect(await tablePrivileges(db, 'anon', table), table).toEqual([]);
      expect(await tablePrivileges(db, 'authenticated', table), table).toEqual([]);
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) {
        expect(await hasColumnPrivilege(db, 'anon', table, privilege), table).toBe(false);
        expect(await hasColumnPrivilege(db, 'authenticated', table, privilege), table).toBe(false);
      }
      for (const actor of [a, 'no_session', 'anon'] as const) {
        await fails(db, actor, `select * from public.${table}`, [], '42501', denied);
        await fails(db, actor, `insert into public.${table} (user_id) values ($1)`, [USER_A], '42501', denied);
        await fails(db, actor, `update public.${table} set user_id = $1`, [USER_A], '42501', denied);
        await fails(db, actor, `delete from public.${table}`, [], '42501', denied);
      }
    }
  });

  it('would show each user only their rows if reading were granted', async () => {
    const { db } = context();
    for (const table of TABLES) {
      await db.exec(`grant select on public.${table} to authenticated`);
      for (const [actor, id] of [
        [a, USER_A],
        [b, USER_B],
      ] as const) {
        const { rows } = await run<{ user_id: string }>(db, actor, `select user_id from public.${table}`);
        expect(rows.length, table).toBeGreaterThan(0);
        expect([...new Set(rows.map((row) => row.user_id))], table).toEqual([id]);
      }
      expect((await run(db, 'no_session', `select * from public.${table}`)).rows, table).toEqual([]);
    }
  });

  it('rejects rows written in another name even if a grant slipped through', async () => {
    const { db } = context();
    for (const table of TABLES) {
      await db.exec(`grant insert on public.${table} to authenticated`);
      await fails(
        db,
        b,
        `insert into public.${table} (user_id) values ($1)`,
        [USER_A],
        '42501',
        'violates row-level security policy',
      );
    }
  });

  it.each([
    ['ent_session_items', 'exercise_id'],
    ['ent_week', 'session_id'],
  ])('has an index of %s that starts with %s', async (table, column) => {
    const { rows } = await context().db.query(
      `select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
        where i.indrelid = $1::regclass and a.attname = $2`,
      [`public.${table}`, column],
    );
    expect(rows).not.toEqual([]);
  });

  it('empties when the account is deleted', async () => {
    const { db } = context();
    const others = await snapshot(db, USER_B);
    await run(db, 'auth_admin', 'delete from auth.users where id = $1', [USER_A]);
    expect(await snapshot(db, USER_A)).toEqual([]);
    expect(await snapshot(db, USER_B)).toEqual(others);
  });
});

describe('every function', () => {
  it('answers not_found for the id of another user in every function', async () => {
    const { db, data } = context();
    const before = await snapshot(db, USER_A);
    for (const [name, call] of Object.entries(WRITES)) {
      const [sql, params] = call(data.a);
      if (params.length > 0) await fails(db, b, sql, params, 'P0001', 'not_found');
      else await run(db, b, sql, params);
      expect(await snapshot(db, USER_A), name).toEqual(before);
    }
    await fails(db, b, 'select public.ent_archive_exercise($1, false)', [data.a.spare], 'P0001', 'not_found');
    // Inside the list of a session of B, new or existing: an exercise of A, or the id of an item of A.
    for (const session of [data.b.session, randomUUID()]) {
      for (const items of [itemList(randomUUID(), data.a.exercise), itemList(data.a.item, data.b.spare)]) {
        await fails(
          db,
          b,
          "select public.ent_save_session($1, $2, 'X', false, $3)",
          [session, session === data.b.session ? 1 : 0, items],
          'P0001',
          'not_found',
        );
      }
    }
    // Loading answers with what is of the caller.
    const loaded = (await run<{ data: string }>(db, b, LOAD)).rows[0]!.data;
    expect(loaded).toContain(data.b.session);
    for (const id of Object.values(data.a)) expect(loaded).not.toContain(id);
    // Rest on the same weekday only reaches the week of B.
    await run(db, b, 'select public.ent_set_day(1, null)');
    expect(await snapshot(db, USER_A)).toEqual(before);
  });

  it('refuses every function without a session', async () => {
    const { db, data } = context();
    const before = await snapshot(db, USER_A);
    for (const [name, call] of [...Object.entries(WRITES), ['ent_load', (): [string, unknown[]] => [LOAD, []]] as const]) {
      const [sql, params] = call(data.a);
      await fails(db, 'anon', sql, params, '42501', `permission denied for function ${name}`);
      await fails(db, 'no_session', sql, params, 'P0001', 'not_found');
    }
    expect(await snapshot(db, USER_A)).toEqual(before);
  });

  // One test connection cannot race itself, so this looks for the lock instead.
  it.each(Object.entries(WRITES))('%s: waits for other changes of the same account only', async (_name, call) => {
    const { db, data } = context();
    const locks = async () => (await db.query("select 1 from pg_locks where locktype = 'advisory'")).rows.length;
    expect(await locks()).toBe(0);
    await run(db, a, ...call(data.a));
    expect(await locks()).toBe(1);
    // B takes a lock of its own, with another key.
    await run(db, b, ...call(data.b));
    expect(await locks()).toBe(2);
  });
});
