import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { expect, it } from 'vitest';
import { DEV_KEY, DEV_PORT, DEV_USER, startServer } from './devServer.ts';

const connect = (url: string) => createClient(url, DEV_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const credentials = { email: DEV_USER.email, password: DEV_USER.password };

it('has its own port and test account', () => {
  expect(DEV_PORT).toBe(54340);
  expect(DEV_USER.email).toBe('entreno@example.test');
});

it('serves the app flows to the real Supabase client', async () => {
  const server = await startServer({ port: 0 });
  try {
    const client = connect(server.url);

    expect((await client.from('ent_exercises').select('id')).error?.code).toBe('42501');
    expect((await client.rpc('ent_start')).error?.code).toBe('42501');
    expect((await client.rpc('ent_load')).error?.code).toBe('42501');
    const wrong = await client.auth.signInWithPassword({ email: DEV_USER.email, password: 'no' });
    expect(wrong.error?.code).toBe('invalid_credentials');

    expect((await client.auth.signInWithPassword(credentials)).error).toBeNull();
    expect((await client.auth.getUser()).data.user?.id).toBe(DEV_USER.id);
    expect((await client.auth.refreshSession()).error).toBeNull();

    expect(await client.rpc('ent_start')).toMatchObject({ error: null, status: 204 });
    // A function without arguments that answers jsonb.
    const loaded = await client.rpc('ent_load');
    expect(loaded).toMatchObject({ error: null, status: 200 });
    expect(loaded.data.settings).toMatchObject({ unit: 'lb', rest_seconds: 90, bar_lb: 45 });
    expect(loaded.data.exercises).toHaveLength(49);

    // A list goes as jsonb, with a null inside.
    const item = {
      id: randomUUID(),
      exercise_id: loaded.data.exercises[0].id as string,
      sets: 3,
      reps_min: 8,
      reps_max: 12,
      rest_seconds: null,
    };
    const session = { p_id: randomUUID(), p_revision: 0, p_name: 'Empuje', p_optional: false, p_items: [item] };
    // And one that answers a number.
    expect(await client.rpc('ent_save_session', session)).toMatchObject({ error: null, status: 200, data: 1 });
    expect((await client.rpc('ent_load')).data.sessions).toEqual([
      { id: session.p_id, name: 'Empuje', optional: false, revision: 1, items: [item] },
    ]);
    const stale = await client.rpc('ent_save_session', { ...session, p_items: [] });
    expect(stale.error).toMatchObject({ code: 'P0001', message: 'conflict' });
    const taken = await client.rpc('ent_save_session', { ...session, p_id: randomUUID(), p_items: [] });
    expect(taken).toMatchObject({ status: 409, error: { code: '23505' } });
    expect((await client.rpc('ent_set_day', { p_weekday: 1, p_session_id: session.p_id })).error).toBeNull();
    expect((await client.rpc('ent_set_day', { p_weekday: 1, p_session_id: null })).error).toBeNull();
    expect((await client.rpc('ent_load')).data.week).toEqual([]);

    // What stage 2 sends: a document as jsonb, a list of numbers and a bigint.
    const workout = {
      id: randomUUID(),
      session_id: session.p_id,
      session_name: 'Empuje',
      date: '2026-12-01',
      started_at: '2026-12-01T10:00:00.000Z',
      finished_at: null,
      discarded: false,
      week_plan: [session.p_id],
      feeling: null,
      note: '',
      exercises: [],
    };
    const send = { p_device: randomUUID(), p_op: randomUUID(), p_known: [] as string[], p_workout: workout };
    expect(await client.rpc('ent_save_workout', send)).toMatchObject({ error: null, data: 'saved' });
    // A list of uuids, with the op the first one left.
    const next = { ...send, p_op: randomUUID(), p_known: [send.p_op] };
    expect(await client.rpc('ent_save_workout', next)).toMatchObject({ error: null, data: 'saved' });
    const late = await client.rpc('ent_save_workout', send);
    expect(late.error).toMatchObject({ code: 'P0001', message: 'out_of_date' });
    const plates = { p_unit: 'kg', p_bar: 15, p_plates: [20, 1.25] };
    expect(await client.rpc('ent_save_plates', plates)).toMatchObject({ error: null, status: 204 });
    const steps = { p_date: new Date().toISOString().slice(0, 10), p_version: 1_800_000_000_000, p_steps: 10 };
    expect(await client.rpc('ent_save_steps', steps)).toMatchObject({ error: null, data: 'saved' });
    const after = (await client.rpc('ent_load')).data;
    expect(after.settings).toMatchObject({ bar_kg: 15, plates_kg: [20, 1.25] });
    expect(after.open_workouts).toMatchObject([{ id: workout.id, device: send.p_device, op: next.p_op }]);

    // Grants are the real ones: the tables are closed and the helpers are not callable.
    expect((await client.from('ent_sessions').select('id')).error?.code).toBe('42501');
    const direct = await client.from('ent_sessions').insert({ id: randomUUID(), name: 'Otra' });
    expect(direct).toMatchObject({ status: 403, error: { code: '42501' } });
    expect((await client.rpc('ent_lock')).error?.code).toBe('42501');

    expect((await client.auth.signOut({ scope: 'local' })).error).toBeNull();
    expect((await client.from('ent_exercises').select('id')).error?.code).toBe('42501');
  } finally {
    await server.close();
  }
}, 60_000);

it('seeds two made-up sessions on their days, with some training done', async () => {
  const server = await startServer({ port: 0, seed: true });
  try {
    const client = connect(server.url);
    await client.auth.signInWithPassword(credentials);
    const { sessions, week, last_times, open_workouts, cardio, steps } = (await client.rpc('ent_load')).data as {
      last_times: unknown[];
      open_workouts: unknown[];
      cardio: unknown[];
      steps: unknown[];
      sessions: { id: string; name: string; items: unknown[] }[];
      week: unknown[];
    };
    expect(sessions.map((s) => s.name)).toEqual(['Empuje', 'Pierna']);
    const [push, legs] = sessions;
    expect(week).toEqual([
      { weekday: 1, session_id: push!.id },
      { weekday: 2, session_id: legs!.id },
      { weekday: 4, session_id: push!.id },
    ]);
    for (const { items } of sessions) expect(items.length).toBeGreaterThan(0);
    expect(last_times).toHaveLength(push!.items.length);
    expect(open_workouts).toEqual([]);
    expect(cardio).toHaveLength(1);
    expect(steps).toHaveLength(1);
  } finally {
    await server.close();
  }
}, 60_000);
