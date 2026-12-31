import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { COLUMNS, restoreSql } from '../tools/restore';
import { createDb, fails, publicTables, run, useDb, USER_A, USER_B } from './helpers';
import { migrate } from './db';
import { seedDemo } from './seed';

type Row = Record<string, unknown>;
type Backup = { format: string; version: number; tables: Record<string, Row[]> };
type Loaded = {
  last_export: string | null;
  open_workouts: Row[];
  recent_workouts: Row[];
  last_times: Row[];
  weeks: { week: string; deload: boolean }[];
  body_weight: Row[];
};

const context = useDb(async (db) => {
  await db.query('insert into auth.users values ($1), ($2)', [USER_A, USER_B]);
  await seedDemo(db, USER_A);
});
const a = { user: USER_A };
const DEVICE = randomUUID();
const read = async <T>(expr: string, args: unknown[] = [], user = USER_A) =>
  (await run<{ data: T }>(context().db, { user }, `select ${expr} as data`, args)).rows[0]!.data;
const load = () => read<Loaded>('public.ent_load()');

it('leaves what there was as it was', async () => {
  const file = 'ent_0005_extras.sql';
  const db = await createDb(file);
  try {
    await db.query('insert into auth.users values ($1)', [USER_A]);
    await seedDemo(db, USER_A);
    const names = await publicTables(db);
    const snapshot = async () => {
      const all: Row = {};
      for (const name of names) {
        const { rows } = await db.query<{ r: Row }>(`select to_jsonb(t) - 'deload' - 'last_export' as r from ${name} t order by 1`);
        all[name] = rows;
      }
      return all;
    };
    const before = await snapshot();
    await migrate(db, file);
    expect(await snapshot()).toEqual(before);
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from ent_workouts where deload');
    expect(rows[0]!.n).toBe(0);
  } finally {
    await db.close();
  }
}, 60_000);

it('keeps one body weight per day, the highest version, and a deleted day stays deleted', async () => {
  const save = (version: number, weight: number | null) =>
    read<string>('public.ent_save_body_weight($1, $2, $3, $4)', ['2026-12-01', version, weight, 'lb']);
  expect(await save(5, 180.5)).toBe('saved');
  expect(await save(5, 190)).toBe('older');
  expect(await save(7, null)).toBe('saved');
  expect(await save(6, 180.5)).toBe('older');
  expect((await load()).body_weight).toEqual([{ date: '2026-12-01', weight: null, unit: 'lb', version: 7 }]);
  expect((await read<Loaded>('public.ent_load()', [], USER_B)).body_weight).toEqual([]);
  const { db } = context();
  await fails(db, a, 'select public.ent_save_body_weight($1, 1, 0, $2)', ['2026-12-02', 'lb'], '23514', 'weight');
  await fails(db, a, 'select public.ent_save_body_weight($1, 1, 80, null)', ['2026-12-02'], 'P0001', 'missing_value');
});

/** A finished workout of today with one set of the exercise. */
function workout(exercise: string, more: Row = {}) {
  const now = new Date().toISOString();
  return {
    id: randomUUID(), session_id: null, session_name: 'X', date: now.slice(0, 10), started_at: now, finished_at: now,
    discarded: false, week_plan: [], feeling: null, note: '',
    exercises: [{
      id: randomUUID(), exercise_id: exercise, measure: 'reps', per_side: false, sets: 1, reps_min: 5, reps_max: 5,
      rest_seconds: 0, skipped: false, checked_at: null, note: '',
      done: [{ id: randomUUID(), weight: 1, unit: 'lb', reps: 5, rir: null, done_at: now }],
    }],
    ...more,
  };
}
const send = (body: Row, op: string, known: string[] = []) =>
  read('public.ent_save_workout($1, $2, $3, $4)', [DEVICE, op, `{${known.join(',')}}`, JSON.stringify(body)]);

it('stores a deload, keeps it when an older app sends without it, and leaves it out of the last time', async () => {
  const before = (await load()).last_times;
  const exercise = String(before[0]!.exercise_id);
  const first = randomUUID();
  const body = workout(exercise, { deload: true });
  await send(body, first);
  const after = await load();
  expect(after.last_times).toEqual(before);
  expect(after.recent_workouts.find((w) => w.id === body.id)).toMatchObject({ deload: true });
  expect(after.weeks[0]).toMatchObject({ deload: true });

  const old: Row = { ...body, note: 'Otra' };
  delete old.deload;
  await send(old, randomUUID(), [first]);
  const kept = (await read<Row[]>('public.ent_history(null, null, 1)'))[0];
  expect(kept).toMatchObject({ id: body.id, note: 'Otra', deload: true });

  // A new one without it is an ordinary one.
  const plain = workout(exercise);
  await send(plain, randomUUID());
  expect((await load()).last_times.find((l) => l.exercise_id === exercise)).toMatchObject({ done: [{ weight: 1 }] });
});

it('counts the sets of each exercise since a day, of finished workouts only', async () => {
  const exercise = String((await load()).last_times[0]!.exercise_id);
  const today = new Date().toISOString().slice(0, 10);
  const mine = workout(exercise);
  await send(mine, randomUUID());
  await send(workout(exercise, { discarded: true }), randomUUID());
  await send(workout(exercise, { finished_at: null }), randomUUID());
  const rows = await read<Row[]>('public.ent_sets_since($1)', [today]);
  expect(rows.filter((r) => r.id === mine.id)).toEqual([{ id: mine.id, date: today, exercise_id: exercise, sets: 1 }]);
  expect(await read('public.ent_sets_since($1)', [today], USER_B)).toEqual([]);
});

it('exports every table and column, and restores the same into another database', async () => {
  const { db } = context();
  const { rows: columns } = await db.query<{ t: string; c: string }>(
    `select table_name as t, column_name as c from information_schema.columns
      where table_schema = 'public' and column_name <> 'user_id' order by 1, ordinal_position`,
  );
  const found: Record<string, string[]> = {};
  for (const { t, c } of columns) (found[t] ??= []).push(c);
  const sorted = (map: Record<string, string[]>) =>
    Object.fromEntries(Object.entries(map).map(([name, list]) => [name, [...list].sort()]));
  expect(sorted(COLUMNS)).toEqual(sorted(found));
  expect(Object.keys(COLUMNS).sort()).toEqual(await publicTables(db));

  await read("public.ent_save_body_weight('2026-12-01', 5, 180.5, 'lb')");
  await read("public.ent_save_steps('2026-12-01', 5, 9000)");
  const exercise = String((await load()).last_times[0]!.exercise_id);
  await send(workout(exercise, { note: `It's "quoted" \\ $restore$ '; drop table ent_sets; --`, deload: true }), randomUUID());
  await send(workout(exercise, { discarded: true }), randomUUID());
  await run(db, a, 'select public.ent_note_export()');
  expect((await load()).last_export).toEqual(expect.any(String));

  const backup = await read<Backup>('public.ent_export()');
  expect(Object.keys(backup.tables).sort()).toEqual(await publicTables(db));
  expect(JSON.stringify(backup)).not.toContain(USER_A);
  for (const [name, rows] of Object.entries(backup.tables)) {
    const { rows: count } = await db.query<{ n: number }>(`select count(*)::int as n from ${name} where user_id = $1`, [USER_A]);
    expect([name, rows.length]).toEqual([name, count[0]!.n]);
    expect([name, rows.length > 0]).toEqual([name, true]);
  }

  const other = await createDb();
  try {
    await other.query('insert into auth.users values ($1)', [USER_B]);
    await other.exec(restoreSql(JSON.parse(JSON.stringify(backup)), USER_B));
    const again = (await run<{ data: Backup }>(other, 'superuser',
      `select set_config('request.jwt.claims', '{"sub":"${USER_B}"}', false), public.ent_export() as data`)).rows[0]!.data;
    expect(again.tables).toEqual(backup.tables);
    await expect(other.exec(restoreSql(backup, USER_B))).rejects.toThrow('not empty');
  } finally {
    await other.close();
  }

  const wrong = (change: Partial<Backup>) => () => restoreSql({ ...backup, ...change }, USER_B);
  expect(wrong({ format: 'x' })).toThrow('not a backup');
  expect(wrong({ version: 2 })).toThrow('version');
  expect(wrong({ tables: { ...backup.tables, other: [] } })).toThrow('table');
  expect(wrong({ tables: { ...backup.tables, ent_steps: [{ 'x) --': 1 }] } })).toThrow('column');
  expect(() => restoreSql(backup, "' or 1=1")).toThrow('account');
}, 60_000);
