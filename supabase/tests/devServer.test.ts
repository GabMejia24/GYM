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
    expect(loaded.data.settings).toEqual({ unit: 'lb', rest_seconds: 90 });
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

it('seeds two made-up sessions on their days', async () => {
  const server = await startServer({ port: 0, seed: true });
  try {
    const client = connect(server.url);
    await client.auth.signInWithPassword(credentials);
    const { sessions, week } = (await client.rpc('ent_load')).data as {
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
  } finally {
    await server.close();
  }
}, 60_000);
