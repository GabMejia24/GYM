import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { createOutbox } from '@/offline/outbox';
import { emptyDevice, refuseToSave } from '@/offline/testData';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';
import { setOnline } from '@/test/phone';
import type { Workout } from '@/training/types';

const config = { ok: true, url: 'https://example.supabase.co', key: 'test-key' } as const;
const NOT_KEPT = 'Este teléfono no está guardando lo que anotas. Si cierras la app, podrías perderlo.';

const account = () =>
  createFakeRest({
    ent_settings: [{ unit: 'lb', rest_seconds: 90 }],
    ent_exercises: [exerciseRow('press', 'Press de banca')],
    ent_sessions: [{ id: 'push', name: 'Empuje', optional: false, archived_at: null }],
    ent_session_items: [
      { id: 'i1', session_id: 'push', exercise_id: 'press', position: 1, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: null },
    ],
    ent_week: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, session_id: 'push' })),
  });
type Rest = ReturnType<typeof account>;

const START = '2027-01-11T10:00:00.000Z';
const local = (extra: Partial<Workout> = {}): Workout => ({
  id: 'w1',
  sessionId: 'push',
  sessionName: 'Empuje',
  date: '2027-01-11',
  startedAt: START,
  finishedAt: null,
  discarded: false,
  weekPlan: ['push'],
  feeling: null,
  note: '',
  exercises: [
    {
      id: 'e',
      exerciseId: 'press',
      measure: 'reps',
      perSide: false,
      sets: 3,
      repsMin: 8,
      repsMax: 12,
      restSeconds: 90,
      skipped: false,
      checkedAt: null,
      note: '',
      done: [{ id: 's-here', weight: 100, unit: 'lb', reps: 10, rir: null, doneAt: START }],
    },
  ],
  ...extra,
});
const keep = (body = local()) => createOutbox('user-a', () => {}).put({ kind: 'workout', id: body.id, body });

/** The server's copy of the same workout, which the phone does not know. */
const there = (rest: Rest, extra: Record<string, unknown>) =>
  rest.tables.ent_workouts.push({
    id: 'w1',
    device: 'other-phone',
    op: 'op-there',
    session_id: 'push',
    session_name: 'Empuje',
    date: '2027-01-11',
    started_at: START,
    finished_at: null,
    discarded: false,
    week_plan: ['push'],
    feeling: null,
    note: '',
    exercises: [],
    ...extra,
  });

async function setup(rest = account()) {
  render(<App config={config} client={{ ...createFakeAuth(session).client, ...rest.client }} />);
  await screen.findByRole('navigation');
  return { rest, user: userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) }) };
}

const sheet = () => within(screen.getByRole('dialog'));
const button = (name: string) => screen.getByRole('button', { name });
const pending = () => screen.queryByText(/Pendiente de enviar/);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const ids = (rest: Rest) => rest.tables.ent_workouts.map((row) => row.id);

beforeEach(() => {
  emptyDevice();
  window.history.replaceState(null, '', '/');
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2027-01-11T10:30:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('what is pending', () => {
  it('is said only after more than 10 seconds, and goes once sent', async () => {
    const rest = account();
    await setup(rest);
    await setOnline(rest, false);
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    vi.advanceTimersByTime(400);
    await user.click(button('Empezar'));
    await user.click(screen.getByRole('link', { name: 'Volver a Hoy' }));
    await wait(8_000);
    expect(pending()).not.toBeInTheDocument();
    await wait(3_000);
    expect(pending()).toBeInTheDocument();
    await setOnline(rest, true);
    await vi.waitFor(() => expect(pending()).not.toBeInTheDocument());
  });
});

describe('without a connection', () => {
  it('says so as a state, not as an error', async () => {
    const rest = account();
    const first = render(<App config={config} client={{ ...createFakeAuth(session).client, ...rest.client }} />);
    await screen.findByRole('navigation');
    first.unmount();
    await setOnline(rest, false);
    await setup(rest);
    expect(screen.getByRole('status')).toHaveTextContent('Sin conexión');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('a phone that cannot save', () => {
  it('warns that closing the app could lose what was noted', async () => {
    const rest = account();
    const { user } = await setup(rest);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Nothing reaches the server, so what was noted stays nowhere but in memory.
    rest.network(false);
    refuseToSave();
    vi.advanceTimersByTime(400);
    await user.click(button('Empezar'));
    await user.click(screen.getByRole('link', { name: 'Volver a Hoy' }));
    expect(screen.getByRole('alert')).toHaveTextContent(NOT_KEPT);
  });
});

describe('what the server did not take', () => {
  it('can be retried', async () => {
    const rest = account();
    rest.fail('ent_save_workout', { code: 'P0001', message: 'too_many_items' });
    keep();
    const { user } = await setup(rest);
    expect(await screen.findByText(/No se pudo enviar el entreno de Empuje del 11 de enero/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Guardar como|Continuar aquí/ })).not.toBeInTheDocument();
    await user.click(button('Reintentar'));
    await vi.waitFor(() => expect(ids(rest)).toEqual(['w1']));
    expect(screen.queryByText(/No se pudo enviar/)).not.toBeInTheDocument();
  });

  it('can be discarded, after asking', async () => {
    const rest = account();
    rest.fail('ent_save_workout', { code: 'P0001', message: 'too_many_items' });
    keep();
    const { user } = await setup(rest);
    await user.click(await screen.findByRole('button', { name: 'Descartar' }));
    expect(sheet().getByText(/no se puede recuperar/)).toBeInTheDocument();
    await user.click(sheet().getByRole('button', { name: 'Cerrar' }));
    expect(screen.getByText(/No se pudo enviar/)).toBeInTheDocument();
    await user.click(button('Descartar'));
    await user.click(sheet().getByRole('button', { name: 'Descartar' }));
    expect(screen.queryByText(/No se pudo enviar/)).not.toBeInTheDocument();
    expect(createOutbox('user-a', () => {}).list()).toEqual([]);
  });

  /** Another tab changes the refused workout, and the server refuses that too. */
  const KEY = 'entreno:out:user-a:workout:w1';
  function refusedAgain() {
    const doc = JSON.parse(localStorage.getItem(KEY)!);
    const body = { ...doc.body, note: 'noted since' };
    localStorage.setItem(KEY, JSON.stringify({ ...doc, body, op: 'op-since', version: doc.version + 1 }));
  }
  const kept = () => createOutbox('user-a', () => {}).list();

  async function askedToDiscard() {
    const rest = account();
    rest.fail('ent_save_workout', { code: 'P0001', message: 'too_many_items' });
    keep();
    const { user } = await setup(rest);
    await user.click(await screen.findByRole('button', { name: 'Descartar' }));
    return user;
  }

  it('closes the question to discard once what it was about has changed', async () => {
    await askedToDiscard();
    await act(async () => {
      refusedAgain();
      window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: 'x' }));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(kept()).toHaveLength(1);
  });

  it('does not discard what changed after it was asked about, even before the screen is told', async () => {
    const user = await askedToDiscard();
    refusedAgain();
    await user.click(sheet().getByRole('button', { name: 'Descartar' }));
    expect(kept()).toMatchObject([{ op: 'op-since' }]);
  });

  it('keeps apart a workout closed elsewhere, after saying sets may repeat', async () => {
    const rest = account();
    there(rest, { finished_at: START });
    keep();
    const { user } = await setup(rest);
    expect(await screen.findByText(/ya se cerró en otro dispositivo/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    await user.click(button('Guardar como otro entreno'));
    expect(sheet().getByText(/Algunas series pueden quedar en los dos entrenos/)).toBeInTheDocument();
    expect(ids(rest)).toHaveLength(1);
    await user.click(sheet().getByRole('button', { name: 'Guardar como otro entreno' }));
    await vi.waitFor(() => expect(ids(rest)).toHaveLength(2));
    expect(screen.queryByText(/ya se cerró/)).not.toBeInTheDocument();
  });

  it('says so when there is no room to keep it apart', async () => {
    const rest = account();
    there(rest, { finished_at: START });
    keep();
    const { user } = await setup(rest);
    await user.click(await screen.findByRole('button', { name: 'Guardar como otro entreno' }));
    refuseToSave();
    await user.click(sheet().getByRole('button', { name: 'Guardar como otro entreno' }));
    expect(sheet().getByText('No hay espacio en este teléfono para guardarlo. Sigue como estaba.')).toBeInTheDocument();
    expect(ids(rest)).toEqual(['w1']);
  });

  it('does not speak of room after a second tap on keeping it apart', async () => {
    const rest = account();
    there(rest, { finished_at: START });
    keep();
    const { user } = await setup(rest);
    await user.click(await screen.findByRole('button', { name: 'Guardar como otro entreno' }));
    const confirm = sheet().getByRole('button', { name: 'Guardar como otro entreno' });
    act(() => {
      confirm.click();
      confirm.click();
    });
    expect(screen.queryByText(/No hay espacio/)).not.toBeInTheDocument();
    await vi.waitFor(() => expect(ids(rest)).toHaveLength(2));
  });

  it('does not give up on a second workout that can be continued later', async () => {
    const rest = account();
    there(rest, {});
    there(rest, { id: 'w2', session_name: 'Pierna', op: 'op-2' });
    keep();
    keep(local({ id: 'w2', sessionName: 'Pierna', exercises: [] }));
    await setup(rest);
    expect(await screen.findByText(/Podrás continuarlo aquí cuando resuelvas el otro/)).toBeInTheDocument();
    expect(screen.queryByText(/ya no se puede enviar/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Continuar aquí' })).toHaveLength(1);
  });

  it('does not say it stays on a phone that cannot save', async () => {
    const rest = account();
    rest.fail('ent_save_workout', { code: 'P0001', message: 'too_many_items' });
    refuseToSave();
    keep();
    await setup(rest);
    expect(await screen.findByText(/No se pudo enviar el entreno/)).toBeInTheDocument();
    expect(screen.queryByText(/Sigue en este teléfono/)).not.toBeInTheDocument();
  });

  it('says the current one has to be finished before continuing another', async () => {
    const rest = account();
    there(rest, {});
    keep();
    keep(local({ id: 'w2', sessionName: 'Pierna', startedAt: '2027-01-11T10:10:00.000Z', exercises: [] }));
    const { user } = await setup(rest);
    await user.click(await screen.findByRole('button', { name: 'Continuar aquí' }));
    expect(sheet().getByText('Primero termina el entreno de Pierna que tienes abierto aquí.')).toBeInTheDocument();
    expect(sheet().queryByRole('button', { name: 'Continuar en este teléfono' })).not.toBeInTheDocument();
  });

  it('continues here a workout that went on elsewhere, after asking', async () => {
    const rest = account();
    there(rest, {});
    keep();
    const { user } = await setup(rest);
    expect(await screen.findByText(/siguió en otro dispositivo/)).toBeInTheDocument();
    // Said once, by the notice.
    expect(screen.queryByRole('heading', { name: 'Entreno en otro dispositivo' })).not.toBeInTheDocument();
    await user.click(button('Continuar aquí'));
    await user.click(sheet().getByRole('button', { name: 'Continuar en este teléfono' }));
    expect(screen.getByRole('link', { name: 'Volver a Hoy' })).toBeInTheDocument();
    await vi.waitFor(() => expect(rest.tables.ent_workouts[0]!.device).not.toBe('other-phone'));
  });
});

describe('a refused correction after finishing offline', () => {
  function pendingCorrection() {
    const body = local({ finishedAt: START, note: 'Corregido' });
    createOutbox('user-a', () => {}).put({ kind: 'workout', id: body.id, body, correction: true, base: 'old' });
  }

  it('offers both sets when the other phone is still training', async () => {
    const rest = account();
    pendingCorrection();
    there(rest, { exercises: [{
      id: 'e', exercise_id: 'press', measure: 'reps', per_side: false, sets: 3,
      reps_min: 8, reps_max: 12, rest_seconds: 90, skipped: false, checked_at: null, note: '',
      done: [{ id: 's-there', weight: 90, unit: 'lb', reps: 8, rir: null, done_at: START }],
    }] });
    const { user } = await setup(rest);
    const merge = await screen.findByRole('button', { name: 'Conservar las series de los dos' });
    expect(screen.queryByText(/borró el entreno/)).toBeNull();
    expect(rest.names()).not.toContain('ent_history');
    await user.click(merge);
    await vi.waitFor(() => expect(rest.tables.ent_workouts).toMatchObject([{
      id: 'w1', finished_at: START, note: 'Corregido',
      exercises: [{ done: [{ id: 's-there' }, { id: 's-here' }] }],
    }]));
  });

  it('keeps the refused correction when the phone cannot store its replacement', async () => {
    const rest = account();
    pendingCorrection();
    there(rest, { discarded: true });
    const { user } = await setup(rest);
    await screen.findByText(/borró el entreno/);
    const full = refuseToSave();
    await user.click(button('Usar lo de este teléfono'));
    expect(await screen.findByText(/Revisa el espacio/)).toBeVisible();
    full.mockRestore();
    expect(createOutbox('user-a', () => {}).list()).toMatchObject([{
      id: 'w1', correction: true, body: { note: 'Corregido' },
    }]);
    expect(ids(rest)).toEqual(['w1']);
  });

  it('can recover a deleted workout with only one visible copy', async () => {
    const rest = account();
    pendingCorrection();
    there(rest, { discarded: true });
    const { user } = await setup(rest);
    await screen.findByText(/borró el entreno/);
    await user.click(button('Usar lo de este teléfono'));
    await vi.waitFor(() => expect(rest.tables.ent_workouts.filter(w => !w.discarded)).toMatchObject([{
      finished_at: START, note: 'Corregido', exercises: [{ done: [{ reps: 10 }] }],
    }]));
    expect(ids(rest).filter(id => id === 'w1')).toHaveLength(1);
    expect(rest.tables.ent_workouts.find(w => w.id === 'w1')?.discarded).toBe(true);
  });
});
