import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { createDb, migrate } from './db.ts';
import { fails, insert, run, useDb, USER_A, USER_B } from './helpers';

interface Account {
  session: string;
  item: string;
  row: string;
  press: string;
  squat: string;
  /** Archived. */
  old: string;
}

/** A started account: settings, three exercises and an archived one, and a session with one of them. */
async function seed(db: PGlite, user: string): Promise<Account> {
  await db.query('insert into auth.users (id) values ($1)', [user]);
  const own = { user_id: user };
  const account: Account = {
    session: randomUUID(),
    item: randomUUID(),
    row: randomUUID(),
    press: randomUUID(),
    squat: randomUUID(),
    old: randomUUID(),
  };
  const exercise = { ...own, muscle: 'back', equipment: 'barbell' };
  await insert(db, 'ent_settings', own);
  await insert(db, 'ent_exercises', { ...exercise, id: account.row, name: 'Remo' });
  await insert(db, 'ent_exercises', { ...exercise, id: account.press, name: 'Press' });
  await insert(db, 'ent_exercises', { ...exercise, id: account.squat, name: 'Sentadilla' });
  await insert(db, 'ent_exercises', { ...exercise, id: account.old, name: 'Antiguo', archived_at: '2026-01-01T00:00:00Z' });
  await insert(db, 'ent_sessions', { ...own, id: account.session, name: 'Tirón' });
  await insert(db, 'ent_session_items', {
    ...own,
    id: account.item,
    session_id: account.session,
    exercise_id: account.row,
    position: 1,
    sets: 3,
    reps_min: 8,
    reps_max: 12,
  });
  return account;
}

const context = useDb(async (db) => ({ a: await seed(db, USER_A), b: await seed(db, USER_B) }));
const a = { user: USER_A };
const b = { user: USER_B };

const PHONE = randomUUID();
const OTHER_PHONE = randomUUID();

const set = (over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  weight: 100 as number | null,
  unit: 'lb',
  reps: 8,
  rir: null as number | null,
  done_at: '2026-12-01T10:05:00+00:00',
  ...over,
});

const exercise = (exerciseId: string, over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  exercise_id: exerciseId,
  measure: 'reps',
  per_side: false,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  skipped: false,
  checked_at: null as string | null,
  note: '',
  done: [set()],
  ...over,
});

const workout = (over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  session_id: context().data.a.session as string | null,
  session_name: 'Tirón',
  date: '2026-12-01',
  started_at: '2026-12-01T10:00:00+00:00',
  finished_at: null as string | null,
  discarded: false,
  week_plan: [context().data.a.session],
  feeling: null as string | null,
  note: '',
  exercises: [exercise(context().data.a.row)],
  ...over,
});

const finished = (day: string, over: Record<string, unknown> = {}) =>
  workout({ date: day, started_at: `${day}T10:00:00+00:00`, finished_at: `${day}T11:00:00+00:00`, ...over });

const SAVE_WORKOUT = 'select public.ent_save_workout($1, $2, $3, $4) as answer';
const SAVE_CARDIO = 'select public.ent_save_cardio($1, $2, $3) as answer';
const SAVE_STEPS = 'select public.ent_save_steps($1, $2, $3) as answer';
const SAVE_PLATES = 'select public.ent_save_plates($1, $2, $3)';

async function answer(sql: string, params: unknown[], actor = a): Promise<string> {
  return (await run<{ answer: string }>(context().db, actor, sql, params)).rows[0]!.answer;
}

const uuids = (list: string[] | null) => (list === null ? null : `{${list.join(',')}}`);

/** One send of a change: its op, and the ops the phone knows about. */
const send = (document: object, op: string, known: string[] | null = [], device = PHONE) =>
  answer(SAVE_WORKOUT, [device, op, uuids(known), JSON.stringify(document)]);

/** A new change that is expected to be saved; answers its op. */
async function save(document: object, known: string[] = [], device = PHONE): Promise<string> {
  const op = randomUUID();
  expect(await send(document, op, known, device)).toBe('saved');
  return op;
}

/** A new change that is expected to be refused. */
const refuses = (document: object, code: string, message: string, known: string[] = [], device = PHONE) =>
  fails(context().db, a, SAVE_WORKOUT, [device, randomUUID(), uuids(known), JSON.stringify(document)], code, message);

/** As `b`, a workout of its own account. */
const saveOfB = (document: object) =>
  run(context().db, b, SAVE_WORKOUT, [OTHER_PHONE, randomUUID(), '{}', JSON.stringify(document)]);

interface Loaded {
  settings: Record<string, unknown>;
  exercises: unknown[];
  sessions: unknown[];
  week: unknown[];
  open_workouts: (ReturnType<typeof workout> & { device: string; op: string })[];
  last_times: { exercise_id: string; date: string; measure: string; sets: number; reps_max: number; done: unknown[] }[];
  cardio: Record<string, unknown>[];
  recent_workouts: { id: string; session_id: string | null; date: string }[];
  steps: { date: string; steps: number; version: number }[];
}

async function load(actor = a): Promise<Loaded> {
  const { rows } = await run<{ data: string }>(context().db, actor, 'select public.ent_load()::text as data');
  return JSON.parse(rows[0]!.data) as Loaded;
}

const TABLES = ['ent_workouts', 'ent_workout_exercises', 'ent_sets', 'ent_cardio', 'ent_steps'];

/** Every stored row of the training tables. */
async function stored(): Promise<string[]> {
  const out: string[] = [];
  for (const table of TABLES) {
    const { rows } = await context().db.query<{ r: string }>(
      `select to_jsonb(t)::text as r from public.${table} t order by 1`,
    );
    out.push(...rows.map((row) => `${table} ${row.r}`));
  }
  return out;
}

async function count(table: string): Promise<number> {
  const { rows } = await context().db.query<{ n: number }>(`select count(*)::int as n from public.${table}`);
  return rows[0]!.n;
}

describe('ent_save_workout', () => {
  it('stores the document as it was sent, and ent_load answers it with device and op', async () => {
    const { a: own } = context().data;
    const document = workout({
      feeling: 'good',
      note: 'bien',
      exercises: [
        exercise(own.press, {
          per_side: true,
          measure: 'seconds',
          done: [set({ weight: 42.5, unit: 'kg', rir: 2 }), set({ weight: null })],
        }),
        exercise(own.row, { skipped: true, note: 'molestia', done: [] }),
        exercise(own.squat, { checked_at: '2026-12-01T10:30:00+00:00', done: [] }),
      ],
    });
    const op = await save(document);
    expect((await load()).open_workouts).toEqual([{ ...document, deload: false, device: PHONE, op }]);
  });

  it('answers saved to the repeat of a send whose answer was lost, writing nothing', async () => {
    const document = workout();
    const op = await save(document);
    const before = await stored();
    expect(await send(document, op)).toBe('saved');
    expect(await send(document, op, null)).toBe('saved');
    expect(await stored()).toEqual(before);
  });

  it('saves a newer change after a lost answer', async () => {
    const { a: own } = context().data;
    const planned = exercise(own.row);
    const document = workout({ exercises: [planned] });
    const first = await save(document);
    const lost = await save(document, [first]);
    // The phone never heard of `lost`, but it knows it sent it.
    const next = { ...document, exercises: [{ ...planned, done: [...planned.done, set()] }] };
    const op = await save(next, [first, lost]);
    expect((await load()).open_workouts).toEqual([{ ...next, deload: false, device: PHONE, op }]);
  });

  it('refuses a late old send after a newer one, changing nothing', async () => {
    const document = workout();
    const first = await save(document);
    await save({ ...document, note: 'nueva' }, [first]);
    const before = await stored();
    await fails(
      context().db,
      a,
      SAVE_WORKOUT,
      [PHONE, first, '{}', JSON.stringify({ ...document, exercises: [] })],
      'P0001',
      'out_of_date',
    );
    expect(await stored()).toEqual(before);
  });

  it('replaces everything with a change that knows the stored one', async () => {
    const { a: own } = context().data;
    const kept = set();
    const first = exercise(own.row, { done: [kept, set()] });
    const second = exercise(own.press);
    const document = workout({ exercises: [first, second] });
    const read = await save(document);
    // Reordered, one set removed and one exercise gone.
    const next = { ...document, exercises: [exercise(own.squat), { ...first, done: [kept] }] };
    const op = await save(next, [read]);
    expect((await load()).open_workouts).toEqual([{ ...next, deload: false, device: PHONE, op }]);
    expect(await count('ent_workout_exercises')).toBe(2);
    expect(await count('ent_sets')).toBe(2);
  });

  it('accepts the same exercise twice', async () => {
    const { a: own } = context().data;
    await save(workout({ exercises: [exercise(own.row), exercise(own.row)] }));
  });

  it('is continued on another phone with the op it read, and the first one then gets other_device', async () => {
    const document = workout();
    const first = await save(document);
    const before = await stored();
    await refuses(document, 'P0001', 'other_device', [], OTHER_PHONE);
    expect(await stored()).toEqual(before);

    const read = (await load()).open_workouts[0]!.op;
    const taken = await save({ ...document, note: 'sigo' }, [read], OTHER_PHONE);
    expect((await load()).open_workouts).toMatchObject([{ device: OTHER_PHONE, op: taken, note: 'sigo' }]);
    await refuses(document, 'P0001', 'other_device', [first]);
  });

  it('refuses a phone that has not seen the stored change, however many changes it made', async () => {
    const { a: own } = context().data;
    const planned = exercise(own.row, { done: [] });
    const document = workout({ exercises: [planned] });
    const read = await save(document);
    const whole = {
      ...document,
      finished_at: '2026-12-01T11:00:00+00:00',
      exercises: [{ ...planned, done: [set(), set(), set()] }],
    };
    await save(whole, [read]);
    const before = await stored();
    // The other phone read the first one, and made many changes of its own offline.
    const stale = { ...document, exercises: [{ ...planned, done: [set()] }] };
    const offline = Array.from({ length: 50 }, () => randomUUID());
    await refuses(stale, 'P0001', 'other_device', [read, ...offline], OTHER_PHONE);
    // The same with the first phone reopened with its old copy.
    await refuses(stale, 'P0001', 'out_of_date', [read, ...offline]);
    expect(await stored()).toEqual(before);
    expect((await load()).last_times).toMatchObject([{ exercise_id: own.row, done: [{}, {}, {}] }]);
  });

  it.each([
    ['replaced', { note: 'sigo' }],
    ['finished', { finished_at: '2026-12-01T11:00:00+00:00' }],
    ['discarded', { discarded: true }],
  ])('is not taken over from an op read before it was %s', async (_name, change) => {
    const document = workout();
    const read = await save(document);
    await save({ ...document, ...change }, [read]);
    const before = await stored();
    await refuses(document, 'P0001', 'other_device', [read], OTHER_PHONE);
    expect(await stored()).toEqual(before);
  });

  it("answers not_found to someone else's exercise, session or workout id, without writing", async () => {
    const { b: other, a: own } = context().data;
    const theirs = workout({ session_id: other.session, exercises: [exercise(other.row)] });
    await saveOfB(theirs);
    const before = await stored();
    await refuses(workout({ exercises: [exercise(other.row)] }), 'P0001', 'not_found');
    await refuses(workout({ exercises: [exercise(own.row), exercise(randomUUID())] }), 'P0001', 'not_found');
    await refuses(workout({ session_id: other.session }), 'P0001', 'not_found');
    await refuses(workout({ id: theirs.id }), 'P0001', 'not_found', [], OTHER_PHONE);
    expect(await stored()).toEqual(before);
  });

  it('answers not_found to ids already used in another workout', async () => {
    const { a: own, b: other } = context().data;
    const mine = workout();
    const theirs = workout({ session_id: other.session, exercises: [exercise(other.row)] });
    await save(mine);
    await saveOfB(theirs);
    const before = await stored();
    for (const used of [mine, theirs]) {
      const [first] = used.exercises;
      await refuses(workout({ exercises: [exercise(own.row, { id: first!.id })] }), 'P0001', 'not_found');
      await refuses(workout({ exercises: [exercise(own.row, { done: [first!.done[0]] })] }), 'P0001', 'not_found');
    }
    expect(await stored()).toEqual(before);
  });

  it('accepts an archived exercise and an archived session', async () => {
    const { db, data } = context();
    await run(db, a, 'select public.ent_archive_session($1)', [data.a.session]);
    await save(workout({ exercises: [exercise(data.a.old)] }));
  });

  it('keeps a session planned on two days of the week twice', async () => {
    const twice = [context().data.a.session, context().data.a.session];
    await save(workout({ week_plan: twice }));
    expect((await load()).open_workouts).toMatchObject([{ week_plan: twice }]);
  });

  it('accepts a workout without session', async () => {
    await save(workout({ session_id: null, week_plan: [] }));
    expect((await load()).open_workouts).toMatchObject([{ session_id: null, week_plan: [] }]);
  });

  it('is not touched by editing the session afterwards', async () => {
    const { db, data } = context();
    const document = workout();
    await save(document);
    const before = await stored();
    const items = [{ id: randomUUID(), exercise_id: data.a.press, sets: 5, reps_min: 3, reps_max: 5, rest_seconds: 60 }];
    await run(db, a, "select public.ent_save_session($1, 1, 'Otro nombre', false, $2)", [
      data.a.session,
      JSON.stringify(items),
    ]);
    await run(db, a, 'select public.ent_archive_session($1)', [data.a.session]);
    expect(await stored()).toEqual(before);
  });

  it('answers a repeated send before looking at its contents', async () => {
    const document = workout();
    const op = await save(document);
    await context().db.query('delete from public.ent_exercises where id = $1', [context().data.a.row]);
    expect(await send(document, op)).toBe('saved');
    expect(await send({ ...document, exercises: 'broken', date: 'never' }, op)).toBe('saved');
  });

  it('takes at most 30 exercises and 20 sets', async () => {
    const { a: own } = context().data;
    const exercises = (n: number) => Array.from({ length: n }, () => exercise(own.row, { done: [] }));
    const sets = (n: number) => Array.from({ length: n }, () => set());
    await refuses(workout({ exercises: exercises(31) }), 'P0001', 'too_many_items');
    await refuses(workout({ exercises: [exercise(own.row, { done: sets(21) })] }), 'P0001', 'too_many_items');
    expect(await stored()).toEqual([]);
    await save(workout({ exercises: exercises(30) }));
    await save(workout({ exercises: [exercise(own.row, { sets: 20, done: sets(20) })] }));
  });

  const broken: [name: string, over: () => Record<string, unknown>, code: string][] = [
    ['no exercise list', () => ({ exercises: undefined }), 'P0001'],
    ['exercises that are not a list', () => ({ exercises: {} }), 'P0001'],
    ['an exercise that is not an object', () => ({ exercises: [1] }), 'P0001'],
    ['no list of sets', () => ({ exercises: [exercise(context().data.a.row, { done: undefined })] }), 'P0001'],
    ['a set without id', () => ({ exercises: [exercise(context().data.a.row, { done: [set({ id: null })] })] }), 'P0001'],
    ['a week plan that is not a list', () => ({ week_plan: null }), 'P0001'],
    ['a null in the week plan', () => ({ week_plan: [null] }), '23514'],
    ['a bad id', () => ({ exercises: [exercise('not-an-id')] }), '22P02'],
    ['a bad date', () => ({ date: '2026-13-40' }), '22008'],
    ['an endless date', () => ({ date: 'infinity' }), '23514'],
    ['an endless start', () => ({ started_at: '-infinity' }), '23514'],
    ['an endless finish', () => ({ finished_at: 'infinity' }), '23514'],
    [
      'an endless check',
      () => ({ exercises: [exercise(context().data.a.row, { checked_at: 'infinity' })] }),
      '23514',
    ],
    [
      'an endless set',
      () => ({ exercises: [exercise(context().data.a.row, { done: [set({ done_at: 'infinity' })] })] }),
      '23514',
    ],
    ['no start', () => ({ started_at: null }), '23502'],
    ['no discarded', () => ({ discarded: undefined }), '23502'],
    ['an unknown feeling', () => ({ feeling: 'great' }), '23514'],
    ['a long note', () => ({ note: 'x'.repeat(501) }), '23514'],
    ['an empty session name', () => ({ session_name: ' ' }), '23514'],
    ['21 planned sets', () => ({ exercises: [exercise(context().data.a.row, { sets: 21 })] }), '23514'],
    ['a reversed range', () => ({ exercises: [exercise(context().data.a.row, { reps_max: 5 })] }), '23514'],
    ['a set without reps', () => ({ exercises: [exercise(context().data.a.row, { done: [set({ reps: 0 })] })] }), '23514'],
    ['a set over 2000', () => ({ exercises: [exercise(context().data.a.row, { done: [set({ weight: 2001 })] })] }), '23514'],
    ['a huge weight', () => ({ exercises: [exercise(context().data.a.row, { done: [set({ weight: 1e9 })] })] }), '22003'],
    ['an unknown unit', () => ({ exercises: [exercise(context().data.a.row, { done: [set({ unit: 'st' })] })] }), '23514'],
    ['rir 5', () => ({ exercises: [exercise(context().data.a.row, { done: [set({ rir: 5 })] })] }), '23514'],
  ];

  it.each(broken)('refuses %s and keeps what was stored', async (_name, over, code) => {
    const document = workout();
    const op = await save(document);
    const before = await stored();
    await refuses({ ...document, ...over() }, code, '', [op]);
    await refuses({ ...workout(), ...over() }, code, '');
    expect(await stored()).toEqual(before);
  });

  it('refuses an id repeated inside the document', async () => {
    const { a: own } = context().data;
    const once = set();
    const same = exercise(own.row);
    await refuses(workout({ exercises: [same, { ...same, done: [] }] }), 'P0001', 'duplicate_item');
    await refuses(
      workout({ exercises: [exercise(own.row, { done: [once] }), exercise(own.press, { done: [once] })] }),
      'P0001',
      'duplicate_item',
    );
    expect(await stored()).toEqual([]);
  });

  const without = (row: object, key: string) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== key));

  it.each(['session_id', 'finished_at', 'feeling', 'weight', 'rir'])(
    'refuses a document without the key %s, which an explicit null is not',
    async (key) => {
      const { a: own } = context().data;
      const done = set({ weight: null, rir: null });
      const planned = exercise(own.row, { done: [done] });
      const document = workout({ session_id: null, finished_at: null, feeling: null, exercises: [planned] });
      const op = await save(document);
      const before = await stored();
      const lacking =
        key === 'weight' || key === 'rir'
          ? { ...document, exercises: [{ ...planned, done: [without(done, key)] }] }
          : without(document, key);
      await refuses(lacking, 'P0001', 'missing_value', [op]);
      expect(await stored()).toEqual(before);
    },
  );

  it('refuses an exercise without the key checked_at, which an explicit null is not', async () => {
    const planned = exercise(context().data.a.row);
    const document = workout({ exercises: [planned] });
    const op = await save(document);
    const before = await stored();
    const lacking = { ...document, exercises: [without(planned, 'checked_at')] };
    await refuses(lacking, 'P0001', 'missing_value', [op]);
    expect(await stored()).toEqual(before);
  });

  it('refuses missing arguments', async () => {
    const { db } = context();
    const document = JSON.stringify(workout());
    const op = randomUUID();
    for (const params of [
      [null, op, '{}', document],
      [PHONE, null, '{}', document],
      [PHONE, op, '{}', null],
      [PHONE, op, '{}', '[]'],
      [PHONE, op, '{}', '{}'],
    ]) {
      await fails(db, a, SAVE_WORKOUT, params, 'P0001', 'missing_value');
    }
  });

  it('takes no list of known ops, or one with nulls, as knowing nothing', async () => {
    const document = workout();
    await save(document);
    for (const known of [null, '{}', '{null}']) {
      await fails(
        context().db,
        a,
        SAVE_WORKOUT,
        [PHONE, randomUUID(), known, JSON.stringify(document)],
        'P0001',
        'out_of_date',
      );
    }
  });
});

describe('open workouts', () => {
  it('are those neither finished nor discarded, of the caller', async () => {
    const { b: other } = context().data;
    const open = workout();
    await save(open);
    await save(finished('2026-12-02'));
    await save(workout({ discarded: true }));
    await saveOfB(workout({ session_id: other.session, exercises: [exercise(other.row)] }));
    expect((await load()).open_workouts.map((w) => w.id)).toEqual([open.id]);
  });
});

describe('recent workouts', () => {
  /** A finished one, started at that hour of the day that many days before the server's today. */
  async function on(days: number, hour = 10, over: Record<string, unknown> = {}) {
    return finished(await daysAgo(days), { started_at: `2026-12-01T${hour}:00:00+00:00`, ...over });
  }

  it('are the finished and not discarded ones of the last 14 days, the latest start first', async () => {
    const { b: other } = context().data;
    const early = await on(0, 10);
    const late = await on(0, 18, { session_id: null });
    const oldest = await on(14, 11);
    // The phone may be a day ahead of the server.
    const ahead = await on(-1, 20);
    for (const document of [early, oldest, late, ahead]) await save(document);
    await save(await on(15, 12));
    await save(await on(0, 13, { discarded: true }));
    await save(await on(0, 14, { finished_at: null }));
    await saveOfB(await on(0, 15, { session_id: other.session, exercises: [exercise(other.row)] }));
    expect((await load()).recent_workouts).toEqual(
      [ahead, late, oldest, early].map(({ id, session_id, date }) => ({ id, session_id, date, deload: false })),
    );
  });

  it('that started at the same time go by id', async () => {
    const ids = [randomUUID(), randomUUID(), randomUUID()].sort();
    for (const id of [ids[2], ids[0], ids[1]]) await save(await on(0, 10, { id }));
    expect((await load()).recent_workouts.map((w) => w.id)).toEqual(ids);
  });
});

describe('last times', () => {
  const done = (weight: number, reps = 8) => ({ weight, unit: 'lb', reps });

  it('ignores the open, the discarded and the exercises without sets, and takes the latest start', async () => {
    const { a: own } = context().data;
    const with100 = (weight: number, over: Record<string, unknown> = {}) => [
      exercise(own.row, { done: [set({ weight })], ...over }),
    ];
    // Sent out of order: the start decides.
    await save(finished('2026-12-03', { exercises: with100(110, { sets: 4 }) }));
    await save(finished('2026-12-02', { exercises: with100(105) }));
    await save(finished('2026-12-04', { discarded: true, exercises: with100(120) }));
    await save(workout({ date: '2026-12-05', started_at: '2026-12-05T10:00:00+00:00', exercises: with100(130) }));
    await save(finished('2026-12-06', { exercises: [exercise(own.row, { done: [] }), exercise(own.press, { done: [] })] }));
    expect((await load()).last_times).toEqual([
      { exercise_id: own.row, date: '2026-12-03', measure: 'reps', sets: 4, reps_max: 12, done: [done(110)] },
    ]);
  });

  it('keeps the sets in order, also of a skipped or archived exercise', async () => {
    const { a: own } = context().data;
    await save(
      finished('2026-12-02', {
        exercises: [exercise(own.old, { skipped: true, done: [set({ weight: 50, reps: 10 }), set({ weight: 55 })] })],
      }),
    );
    expect((await load()).last_times).toEqual([
      { exercise_id: own.old, date: '2026-12-02', measure: 'reps', sets: 3, reps_max: 12, done: [done(50, 10), done(55)] },
    ]);
  });

  it('carries the measure of that day, not the one of the library now', async () => {
    const { db, data } = context();
    await save(finished('2026-12-02', { exercises: [exercise(data.a.press, { measure: 'seconds' })] }));
    await db.query("update public.ent_exercises set measure = 'meters' where id = $1", [data.a.press]);
    expect((await load()).last_times).toMatchObject([{ exercise_id: data.a.press, measure: 'seconds' }]);
  });

  it('does not count a checked exercise without sets, nor lets it hide an earlier one with sets', async () => {
    const { a: own } = context().data;
    const checked = { checked_at: '2026-12-03T10:30:00+00:00', done: [] };
    await save(finished('2026-12-02', { exercises: [exercise(own.row, { done: [set({ weight: 60 })] })] }));
    await save(finished('2026-12-03', { exercises: [exercise(own.row, checked), exercise(own.press, checked)] }));
    expect((await load()).last_times).toEqual([
      { exercise_id: own.row, date: '2026-12-02', measure: 'reps', sets: 3, reps_max: 12, done: [done(60)] },
    ]);
  });

  it('takes, of an exercise repeated in a workout, the one with most sets, then the first', async () => {
    const { a: own } = context().data;
    await save(
      finished('2026-12-02', {
        exercises: [
          exercise(own.row, { sets: 1, done: [set({ weight: 10 })] }),
          exercise(own.row, { sets: 2, done: [set({ weight: 20 }), set({ weight: 25 })] }),
          exercise(own.press, { sets: 3, done: [set({ weight: 30 })] }),
          exercise(own.press, { sets: 4, reps_max: 12, done: [set({ weight: 40 })] }),
        ],
      }),
    );
    const times = (await load()).last_times;
    expect(times.find((t) => t.exercise_id === own.row)).toMatchObject({ sets: 2, done: [done(20), done(25)] });
    expect(times.find((t) => t.exercise_id === own.press)).toMatchObject({ sets: 3, done: [done(30)] });
    expect(times).toHaveLength(2);
  });

  it('carries the top of the range planned that day', async () => {
    const { a: own } = context().data;
    await save(finished('2026-12-02', { exercises: [exercise(own.row, { reps_min: 6, reps_max: 10 })] }));
    expect((await load()).last_times).toMatchObject([{ exercise_id: own.row, reps_max: 10 }]);
  });

  it('holds only what is of the caller', async () => {
    await save(finished('2026-12-02'));
    expect((await load(b)).last_times).toEqual([]);
  });
});

const cardio = (over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  activity: 'bike',
  date: '2026-12-01',
  started_at: '2026-12-01T10:00:00+00:00',
  seconds: 600,
  manual: false,
  deleted: false,
  ...over,
});

const sendCardio = (entry: object, op: string, known: string[] | null = []) =>
  answer(SAVE_CARDIO, [op, uuids(known), JSON.stringify(entry)]);

async function saveCardio(entry: object, known: string[] = []): Promise<string> {
  const op = randomUUID();
  expect(await sendCardio(entry, op, known)).toBe('saved');
  return op;
}

const refusesCardio = (entry: object, op: string, known: string[] | null, message = 'out_of_date', actor = a) =>
  fails(context().db, actor, SAVE_CARDIO, [op, uuids(known), JSON.stringify(entry)], 'P0001', message);

describe('cardio', () => {
  it('answers saved to the repeat of a send, writing nothing', async () => {
    const entry = cardio();
    const op = await saveCardio(entry);
    const before = await stored();
    expect(await sendCardio(entry, op)).toBe('saved');
    expect(await sendCardio({ ...entry, seconds: 'broken' }, op, null)).toBe('saved');
    expect(await stored()).toEqual(before);
    expect((await load()).cardio).toEqual([{ ...entry, op }]);
  });

  it('is replaced by a change that knows the stored one, also after a lost answer', async () => {
    const entry = cardio();
    const first = await saveCardio(entry);
    const lost = await saveCardio({ ...entry, seconds: 700 }, [first]);
    const next = { ...entry, seconds: 900, activity: 'run', manual: true };
    const op = await saveCardio(next, [first, lost]);
    expect((await load()).cardio).toEqual([{ ...next, op }]);
  });

  it('refuses a change that has not seen the stored one, and a late old send', async () => {
    const entry = cardio();
    const first = await saveCardio(entry);
    await saveCardio({ ...entry, seconds: 700 }, [first]);
    const before = await stored();
    await refusesCardio({ ...entry, seconds: 1 }, randomUUID(), [first, randomUUID()]);
    await refusesCardio(entry, first, []);
    await refusesCardio(entry, randomUUID(), null);
    expect(await stored()).toEqual(before);
  });

  it('does not show what is deleted, and a late copy cannot bring it back', async () => {
    const entry = cardio();
    const first = await saveCardio(entry);
    const gone = await saveCardio({ ...entry, deleted: true }, [first]);
    expect((await load()).cardio).toEqual([]);
    await refusesCardio(entry, first, []);
    await refusesCardio(entry, randomUUID(), [first]);
    await refusesCardio(entry, randomUUID(), []);
    expect((await load()).cardio).toEqual([]);
    expect(await sendCardio({ ...entry, deleted: true }, gone, [first])).toBe('saved');
  });

  it('answers the last 20, the latest first', async () => {
    const at = (n: number) => `2026-11-${String(n).padStart(2, '0')}T10:00:00+00:00`;
    for (let n = 1; n <= 22; n++) await saveCardio(cardio({ started_at: at(n) }));
    await saveCardio(cardio({ started_at: at(23), deleted: true }));
    const { cardio: loaded } = await load();
    expect(loaded.map((c) => c.started_at)).toEqual(Array.from({ length: 20 }, (_, i) => at(22 - i)));
  });

  it("answers not_found to another account's id", async () => {
    const entry = cardio();
    const op = await saveCardio(entry);
    const before = await stored();
    // Not even knowing its op.
    await refusesCardio(entry, randomUUID(), [op], 'not_found', b);
    await refusesCardio(entry, op, [], 'not_found', b);
    expect(await stored()).toEqual(before);
    expect((await load(b)).cardio).toEqual([]);
  });

  // The lock is per account, so another one may create the same id between the check and the
  // write. One connection cannot race itself: instead, a policy made for this test hides the
  // row from the check only, and the write then meets it, as it would after losing that race.
  it('does not overwrite the entry of another account that its check did not see', async () => {
    const { db } = context();
    const entry = cardio();
    await saveCardio(entry);
    const before = await stored();
    await db.exec(`
      create sequence public.ent_test_reads;
      grant usage on sequence public.ent_test_reads to migrator;
      alter table public.ent_cardio force row level security;
      create policy hidden_once on public.ent_cardio to migrator
        using (nextval('public.ent_test_reads') > 1) with check (true);
    `);
    await refusesCardio({ ...entry, seconds: 1 }, randomUUID(), [], 'not_found', b);
    await db.exec('alter table public.ent_cardio no force row level security');
    expect(await stored()).toEqual(before);
  });

  it('refuses a missing op', async () => {
    await fails(context().db, a, SAVE_CARDIO, [null, '{}', JSON.stringify(cardio())], 'P0001', 'missing_value');
    expect(await stored()).toEqual([]);
  });

  it.each([
    ['an unknown activity', { activity: 'swim' }, '23514'],
    ['no seconds', { seconds: 0 }, '23514'],
    ['more than a day', { seconds: 86401 }, '23514'],
    ['no manual', { manual: undefined }, '23502'],
    ['a bad start', { started_at: 'soon' }, '22007'],
    ['an endless date', { date: 'infinity' }, '23514'],
    ['an endless start', { started_at: '-infinity' }, '23514'],
    ['no id', { id: null }, 'P0001'],
  ])('refuses %s', async (_name, over, code) => {
    await fails(context().db, a, SAVE_CARDIO, [randomUUID(), '{}', JSON.stringify(cardio(over))], code, '');
    expect(await stored()).toEqual([]);
  });
});

/** Local YYYY-MM-DD, as many days before the server's today. */
async function daysAgo(days: number): Promise<string> {
  const { rows } = await context().db.query<{ d: string }>('select (current_date - $1::int)::text as d', [days]);
  return rows[0]!.d;
}

describe('steps', () => {
  it('has one number per day, and the highest version wins', async () => {
    const today = await daysAgo(0);
    const version = 1_800_000_000_000;
    expect(await answer(SAVE_STEPS, [today, version, 4000])).toBe('saved');
    expect(await answer(SAVE_STEPS, [today, version, 4000])).toBe('older');
    expect(await answer(SAVE_STEPS, [today, version - 1, 9999])).toBe('older');
    expect((await load()).steps).toEqual([{ date: today, steps: 4000, version }]);
    expect(await answer(SAVE_STEPS, [today, version + 1, 3000])).toBe('saved');
    expect((await load()).steps).toEqual([{ date: today, steps: 3000, version: version + 1 }]);
    expect((await load(b)).steps).toEqual([]);
  });

  it('answers the last 60 days', async () => {
    const days = [await daysAgo(61), await daysAgo(59), await daysAgo(1)];
    for (const day of days) await answer(SAVE_STEPS, [day, 1, 100]);
    expect((await load()).steps.map((s) => s.date)).toEqual([days[2], days[1]]);
  });

  it('refuses what is out of range or missing', async () => {
    const { db } = context();
    await fails(db, a, SAVE_STEPS, ['2026-12-01', 1, -1], '23514', '');
    await fails(db, a, SAVE_STEPS, ['2026-12-01', 1, 200_001], '23514', '');
    await fails(db, a, SAVE_STEPS, ['infinity', 1, 1], '23514', '');
    await fails(db, a, SAVE_STEPS, ['-infinity', 1, 1], '23514', '');
    await fails(db, a, SAVE_STEPS, [null, 1, 1], 'P0001', 'missing_value');
    await fails(db, a, SAVE_STEPS, ['2026-12-01', null, 1], 'P0001', 'missing_value');
    await fails(db, a, SAVE_STEPS, ['2026-12-01', 1, null], 'P0001', 'missing_value');
    expect(await stored()).toEqual([]);
  });
});

const DEFAULTS = {
  bar_lb: 45,
  bar_kg: 20,
  plates_lb: [45, 35, 25, 10, 5, 2.5],
  plates_kg: [25, 20, 15, 10, 5, 2.5, 1.25],
};

const savePlates = (unit: string, bar: number, plates: number[]) =>
  run(context().db, a, SAVE_PLATES, [unit, bar, `{${plates.join(',')}}`]);

describe('bar and plates', () => {
  it('start with the usual ones and change one unit at a time', async () => {
    expect((await load()).settings).toEqual({ unit: 'lb', rest_seconds: 90, ...DEFAULTS });
    await savePlates('kg', 15, [20, 10, 1.25]);
    expect((await load()).settings).toEqual({
      unit: 'lb',
      rest_seconds: 90,
      ...DEFAULTS,
      bar_kg: 15,
      plates_kg: [20, 10, 1.25],
    });
    await savePlates('lb', 0, []);
    expect((await load()).settings).toMatchObject({ bar_lb: 0, plates_lb: [], bar_kg: 15 });
    expect((await load(b)).settings).toEqual({ unit: 'lb', rest_seconds: 90, ...DEFAULTS });
  });

  it.each([
    ['a negative plate', 'lb', 45, '{45,-5}', '23514', 'invalid_plates'],
    ['a plate of nothing', 'lb', 45, '{45,0}', '23514', 'invalid_plates'],
    ['a repeated plate', 'lb', 45, '{45,45.00}', '23514', 'invalid_plates'],
    ['an empty plate', 'lb', 45, '{45,null}', '23514', 'invalid_plates'],
    ['a plate over 2000', 'lb', 45, '{2001}', '23514', 'invalid_plates'],
    ['a table of plates', 'lb', 45, '{{1,2},{3,4}}', '23514', 'invalid_plates'],
    ['13 plates', 'lb', 45, '{1,2,3,4,5,6,7,8,9,10,11,12,13}', 'P0001', 'too_many_items'],
    ['a negative bar', 'lb', -1, '{45}', '23514', ''],
    ['an unknown unit', 'st', 45, '{45}', '23514', 'invalid_unit'],
    ['no plates', 'lb', 45, null, 'P0001', 'missing_value'],
    ['no bar', 'lb', null, '{45}', 'P0001', 'missing_value'],
  ])('refuses %s', async (_name, unit, bar, plates, code, message) => {
    await fails(context().db, a, SAVE_PLATES, [unit, bar, plates], code, message);
    expect((await load()).settings).toEqual({ unit: 'lb', rest_seconds: 90, ...DEFAULTS });
  });

  it('takes 12 plates', async () => {
    await savePlates('lb', 45, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect((await load()).settings.plates_lb).toHaveLength(12);
  });

  it('needs a started account', async () => {
    await context().db.query('delete from public.ent_settings');
    await fails(context().db, a, SAVE_PLATES, ['lb', 45, '{45}'], 'P0001', 'not_found');
  });
});

describe('the published app', () => {
  it('finds every key of stage 1 as it was', async () => {
    const { data } = context();
    const loaded = await load();
    expect(Object.keys(loaded).sort()).toEqual(
      ['bests', 'body_weight', 'cardio', 'exercises', 'last_export', 'last_times', 'open_workouts', 'recent_workouts', 'sessions', 'settings', 'steps', 'week', 'weeks'].sort(),
    );
    expect(loaded.settings).toMatchObject({ unit: 'lb', rest_seconds: 90 });
    expect(loaded.exercises).toHaveLength(4);
    expect(loaded.exercises[0]).toEqual({
      id: data.a.old,
      name: 'Antiguo',
      muscle: 'back',
      equipment: 'barbell',
      measure: 'reps',
      per_side: false,
      is_basic: false,
      note: '',
      custom: true,
      archived: true,
    });
    expect(loaded.sessions).toEqual([
      {
        id: data.a.session,
        name: 'Tirón',
        optional: false,
        revision: 1,
        items: [{ id: data.a.item, exercise_id: data.a.row, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: null }],
      },
    ]);
    expect(loaded.week).toEqual([]);
  });

  it('saves its settings without touching bars or plates', async () => {
    await savePlates('lb', 35, [25]);
    await run(context().db, a, "select public.ent_save_settings('kg', 60)");
    expect((await load()).settings).toEqual({
      unit: 'kg',
      rest_seconds: 60,
      ...DEFAULTS,
      bar_lb: 35,
      plates_lb: [25],
    });
  });
});

it('keeps the data of an account that existed before this migration', async () => {
  const db = await createDb('ent_0003');
  try {
    await seed(db, USER_A);
    const snapshot = async () =>
      (
        await db.query<{ r: string }>(
          `select to_jsonb(s)::text as r from public.ent_settings s
           union all select to_jsonb(e)::text from public.ent_exercises e
           union all select to_jsonb(i)::text from public.ent_session_items i order by 1`,
        )
      ).rows.map((row) => JSON.parse(row.r) as Record<string, unknown>);
    const before = await snapshot();
    await migrate(db, 'ent_0003_training.sql');
    const after = await snapshot();
    expect(after).toHaveLength(before.length);
    for (const row of before) expect(after).toContainEqual(expect.objectContaining(row));
    const { rows } = await db.query<{ bar: string }>(
      'select bar_lb::float as bar from public.ent_settings where user_id = $1',
      [USER_A],
    );
    expect(rows).toEqual([{ bar: 45 }]);
  } finally {
    await db.close();
  }
}, 60_000);
