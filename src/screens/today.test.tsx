import { createEvent, fireEvent, act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import type { DataClient } from '@/gym/api';
import { useToday } from '@/gym/useToday';
import { deviceId } from '@/offline/deviceStore';
import { createOutbox } from '@/offline/outbox';
import { emptyDevice } from '@/offline/testData';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';
import { setOnline } from '@/test/phone';
import type { Workout } from '@/training/types';

const config = { ok: true, url: 'https://example.supabase.co', key: 'test-key' } as const;

const item = (id: string, exercise_id: string, position: number, extra = {}) => ({
  id,
  session_id: 'push',
  exercise_id,
  position,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: null,
  ...extra,
});

const sessionRow = (id: string, name: string, optional = false) => ({ id, name, optional, archived_at: null });

/** Monday: Empuje. Tuesday: Cardio suave, optional. The rest of the week is rest. */
const data = () => ({
  ent_settings: [{ unit: 'lb', rest_seconds: 90 }],
  ent_exercises: [
    exerciseRow('press', 'Press de banca'),
    exerciseRow('plank', 'Plancha', { measure: 'seconds' }),
    exerciseRow('lunge', 'Zancada', { per_side: true }),
    exerciseRow('carry', 'Paseo del granjero', { measure: 'meters' }),
  ],
  ent_sessions: [sessionRow('push', 'Empuje'), sessionRow('easy', 'Suave', true)],
  ent_session_items: [
    item('1', 'press', 1),
    item('2', 'plank', 2, { reps_min: 30, reps_max: 60, rest_seconds: 45 }),
    item('3', 'lunge', 3, { sets: 2, reps_min: 8, reps_max: 8, rest_seconds: 0 }),
    item('4', 'carry', 4, { reps_min: 30, reps_max: 40 }),
  ],
  ent_week: [
    { weekday: 1, session_id: 'push' },
    { weekday: 2, session_id: 'easy' },
  ],
});

type Seed = Parameters<typeof createFakeRest>[0];

async function setup(seed: Seed = data(), client?: DataClient) {
  const rest = createFakeRest(seed);
  // Hoy appears a little before the time of the test: its main button takes no tap as it appears.
  const now = Date.now();
  vi.setSystemTime(now - 400);
  render(<App config={config} client={{ ...createFakeAuth(session).client, ...(client ?? rest.client) }} />);
  await screen.findByRole('navigation');
  const user = userEvent.setup();
  vi.setSystemTime(now);
  return { rest, user };
}

/** Sets done at the given time, as the server stores them. */
const sets = (count: number, weight: number, reps: number, done_at: string) =>
  Array.from({ length: count }, (_, i) => ({ id: `${done_at}-${i}`, weight, unit: 'lb', reps, rir: null, done_at }));

const performed = (exercise_id: string, done: Record<string, unknown>[] = []) => ({
  id: `of-${exercise_id}`,
  exercise_id,
  measure: 'reps',
  per_side: false,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  skipped: false,
  note: '',
  done,
});

/** A workout on the server, open unless told otherwise. Times are local, as `at` sets them. */
function serverWorkout(extra: Record<string, unknown> = {}) {
  return {
    id: 'w1',
    device: deviceId(),
    op: 'op-1',
    session_id: 'push',
    session_name: 'Empuje',
    date: '2027-01-11',
    started_at: new Date(2027, 0, 11, 11, 0).toISOString(),
    finished_at: null as string | null,
    discarded: false,
    week_plan: ['push'],
    feeling: null,
    note: '',
    exercises: [performed('press')],
    ...extra,
  };
}

const finishedOn = (day: number, extra: Record<string, unknown> = {}) => {
  const moment = new Date(2027, 0, day, 10, 0).toISOString();
  return serverWorkout({
    id: `done-${day}`,
    date: `2027-01-${String(day).padStart(2, '0')}`,
    started_at: moment,
    finished_at: moment,
    ...extra,
  });
};

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const sheet = () => within(screen.getByRole('dialog'));
const heading = (name: string) => screen.queryByRole('heading', { level: 2, name });
const storedWorkouts = (rest: ReturnType<typeof createFakeRest>) => rest.tables.ent_workouts;

/** Local time, in January 2027: the 11th is a Monday. */
const at = (day: number, hours = 12, minutes = 0, seconds = 0, ms = 0) =>
  vi.setSystemTime(new Date(2027, 0, day, hours, minutes, seconds, ms));
const comeBack = () => act(() => void document.dispatchEvent(new Event('visibilitychange')));
const week = () => within(screen.getByRole('list', { name: 'Tu semana' }));
const exercises = () => within(screen.getByRole('list', { name: 'Ejercicios de hoy' }));
const days = () => week().getAllByRole('img').map((day) => day.getAttribute('aria-label'));

beforeEach(() => {
  emptyDevice();
  window.history.replaceState(null, '', '/');
  vi.useFakeTimers({ toFake: ['Date'] });
  at(11);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('today', () => {
  it('shows the date, the week with today marked, and the session of today', async () => {
    await setup();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Hoy');
    expect(screen.getByText('Lunes, 11 de enero')).toBeInTheDocument();
    expect(days()).toEqual([
      'Lunes, hoy: Empuje',
      'Martes: Suave',
      'Miércoles: descanso',
      'Jueves: descanso',
      'Viernes: descanso',
      'Sábado: descanso',
      'Domingo: descanso',
    ]);
    expect(week().getByRole('img', { name: /hoy/ }).closest('li')).toHaveAttribute('aria-current', 'date');
    expect(week().queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Empuje' })).toBeInTheDocument();
    expect(screen.queryByText('Opcional')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar sesión' })).toHaveAttribute('href', '/rutina/push?dia=1');
  });

  it('lists each exercise with its sets and range', async () => {
    await setup();
    expect(exercises().getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'Press de banca3 series de 8 a 12Nuevo',
      'Plancha3 series de 30 a 60 s · descanso 45 sNuevo',
      'Zancada2 series de 8 por lado · sin descansoNuevo',
      'Paseo del granjero3 series de 30 a 40 mNuevo',
    ]);
  });

  it('says it is a rest day', async () => {
    at(13);
    await setup();
    expect(screen.getByRole('heading', { level: 2, name: 'Descanso' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Editar sesión' })).not.toBeInTheDocument();
  });

  it('says the session of today is optional', async () => {
    at(12);
    await setup();
    expect(screen.getByText('Opcional')).toBeInTheDocument();
    expect(screen.getByText('Todavía no tiene ejercicios.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar sesión' })).toHaveAttribute('href', '/rutina/easy?dia=2');
  });

  it('offers to set up the routine when the week is empty', async () => {
    await setup({ ...data(), ent_week: [] });
    expect(screen.getByRole('link', { name: 'Armar mi rutina' })).toHaveAttribute('href', '/rutina');
    expect(screen.queryByRole('heading', { level: 2, name: 'Descanso' })).not.toBeInTheDocument();
  });

  it('moves to the next day after midnight on coming back', async () => {
    at(11, 23, 59);
    await setup();
    at(12, 0, 1);
    comeBack();
    expect(screen.getByText('Martes, 12 de enero')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Suave' })).toBeInTheDocument();
    expect(days()[1]).toBe('Martes, hoy: Suave');
  });
});

describe('the weight of each exercise', () => {
  const lastWeek = (reps: number) =>
    finishedOn(4, { exercises: [performed('press', sets(3, 100, reps, '2027-01-04T14:00:00Z'))] });
  const press = () => exercises().getAllByRole('listitem')[0]!;

  it('is the one of last time, with nothing said', async () => {
    await setup({ ...data(), ent_workouts: [lastWeek(10)] });
    expect(press()).toHaveTextContent('100 lb');
    expect(press()).not.toHaveTextContent(/Subes peso|Nuevo/);
  });

  it('says when it goes up', async () => {
    await setup({ ...data(), ent_workouts: [lastWeek(12)] });
    expect(press()).toHaveTextContent('102.5 lb');
    expect(press()).toHaveTextContent('Subes peso');
  });

  it('is shown in the unit chosen', async () => {
    await setup({ ...data(), ent_settings: [{ unit: 'kg', rest_seconds: 90 }], ent_workouts: [lastWeek(10)] });
    expect(press()).toHaveTextContent('45.5 kg');
  });
});

describe('the finished days', () => {
  const trained = () => days().filter((day) => day!.endsWith('entrenado'));

  it('fills the days of this week with a finished workout', async () => {
    at(13);
    await setup({
      ...data(),
      ent_workouts: [finishedOn(10), finishedOn(11), finishedOn(12, { discarded: true }), finishedOn(13)],
    });
    expect(trained()).toEqual(['Lunes: Empuje, entrenado', 'Miércoles, hoy: descanso, entrenado']);
  });

  it('counts what is only on the phone, once', async () => {
    const moment = new Date(2027, 0, 11, 10, 0).toISOString();
    createOutbox('user-a', () => {}).put({
      kind: 'workout',
      id: 'local',
      body: {
        id: 'local',
        sessionId: 'push',
        sessionName: 'Empuje',
        date: '2027-01-11',
        startedAt: moment,
        finishedAt: moment,
        discarded: false,
        weekPlan: [],
        feeling: null,
        note: '',
        exercises: [],
      },
    });
    const rest = createFakeRest(data());
    rest.fail('ent_save_workout');
    await setup(data(), rest.client);
    expect(trained()).toEqual(['Lunes, hoy: Empuje, entrenado']);
    expect(button('Entrenar otra vez')).toBeInTheDocument();
  });

});

describe('the main button', () => {
  it('starts the session of today and goes to train', async () => {
    const { rest, user } = await setup();
    await user.click(button('Empezar'));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Press de banca');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(storedWorkouts(rest)).toHaveLength(1));
    await user.click(screen.getByRole('link', { name: 'Volver a Hoy' }));
    expect(screen.getByRole('link', { name: 'Continuar' })).toHaveAttribute('href', '/entrenar');
    expect(screen.queryByRole('button', { name: /Empezar|Elegir/ })).not.toBeInTheDocument();
  });

  it('goes back to Hoy from the training screen with nothing open', async () => {
    window.history.replaceState(null, '', '/entrenar');
    await setup();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Hoy');
  });

  it('continues the open workout, whatever session it is, saying which', async () => {
    await setup({ ...data(), ent_workouts: [serverWorkout({ session_id: 'easy', session_name: 'Suave' })] });
    expect(heading('Suave')).toBeInTheDocument();
    expect(screen.getByText('Sin terminar')).toBeInTheDocument();
    expect(exercises().getByRole('listitem')).toHaveTextContent('Press de banca3 series de 8 a 12Nuevo');
    expect(screen.getByRole('link', { name: 'Continuar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Empezar' })).not.toBeInTheDocument();
  });

  it('offers to train again once the session of today is finished', async () => {
    await setup({ ...data(), ent_workouts: [finishedOn(11)] });
    expect(button('Entrenar otra vez')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Empezar' })).not.toBeInTheDocument();
  });

  it('still says Empezar when what was finished today is another session', async () => {
    await setup({ ...data(), ent_workouts: [finishedOn(11, { session_id: 'easy', session_name: 'Suave' })] });
    expect(button('Empezar')).toBeInTheDocument();
  });

  it('is not there for a session with no exercises', async () => {
    at(12);
    await setup();
    expect(screen.queryByRole('button', { name: 'Empezar' })).not.toBeInTheDocument();
  });

  it('lets another session be chosen on a rest day', async () => {
    at(13);
    const { user } = await setup();
    expect(screen.queryByRole('button', { name: 'Empezar' })).not.toBeInTheDocument();
    await user.click(button('Elegir una sesión'));
    await user.click(sheet().getByRole('button', { name: /Empuje/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(heading('Empuje')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar sesión' })).toHaveAttribute('href', '/rutina/push');
    expect(button('Empezar')).toBeInTheDocument();
  });

  it('lets another session be chosen on a training day too', async () => {
    const { rest, user } = await setup();
    await user.click(button('Elegir otra sesión'));
    await user.click(sheet().getByRole('button', { name: /Suave/ }));
    expect(heading('Suave')).toBeInTheDocument();
    await user.click(button('Elegir otra sesión'));
    await user.click(sheet().getByRole('button', { name: /Empuje/ }));
    await user.click(button('Empezar'));
    await vi.waitFor(() => expect(storedWorkouts(rest)[0]).toMatchObject({ session_id: 'push' }));
  });
});

describe('a workout open elsewhere', () => {
  const elsewhere = () => ({ ...data(), ent_workouts: [serverWorkout({ device: 'other-phone' })] });

  it('asks before passing it to this phone', async () => {
    const { rest, user } = await setup(elsewhere());
    expect(heading('Entreno en otro dispositivo')).toBeInTheDocument();
    expect(screen.getByText(/^Empuje, empezado el lunes, 11 de enero/)).toBeInTheDocument();
    expect(button('Empezar')).toBeInTheDocument();
    await user.click(button('Continuar aquí'));
    expect(storedWorkouts(rest)[0]).toMatchObject({ device: 'other-phone' });
    await user.click(sheet().getByRole('button', { name: 'Cerrar' }));
    expect(heading('Entreno en otro dispositivo')).toBeInTheDocument();
    await user.click(button('Continuar aquí'));
    await user.click(sheet().getByRole('button', { name: 'Continuar en este teléfono' }));
    expect(screen.getByRole('link', { name: 'Volver a Hoy' })).toBeInTheDocument();
    await vi.waitFor(() => expect(storedWorkouts(rest)[0]).toMatchObject({ device: deviceId() }));
  });

  it('cannot be taken while one is open here', async () => {
    await setup({
      ...data(),
      ent_workouts: [serverWorkout(), serverWorkout({ id: 'w2', op: 'op-2', device: 'other-phone' })],
    });
    expect(heading('Entreno en otro dispositivo')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continuar aquí' })).not.toBeInTheDocument();
    expect(screen.getByText('Para continuarlo aquí, termina primero el de este teléfono.')).toBeInTheDocument();
  });
});

describe('a forgotten workout', () => {
  const lastSet = new Date(2027, 0, 10, 18, 5).toISOString();
  const forgotten = (done = sets(1, 100, 10, lastSet)) => ({
    ...data(),
    ent_workouts: [
      serverWorkout({
        date: '2027-01-10',
        started_at: new Date(2027, 0, 10, 17, 30).toISOString(),
        exercises: [performed('press', done)],
      }),
    ],
  });

  it('offers to finish it at its last set, or to go on', async () => {
    const { rest, user } = await setup(forgotten());
    expect(screen.getByText('Última serie: domingo, 10 de enero, 18:05.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Continuar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Descartar' })).not.toBeInTheDocument();
    expect(storedWorkouts(rest)[0]!.finished_at).toBeNull();
    await user.click(button('Terminar'));
    await vi.waitFor(() => expect(storedWorkouts(rest)[0]!.finished_at).toBe(lastSet));
    expect(button('Empezar')).toBeInTheDocument();
  });

  it('goes on to training', async () => {
    const { user } = await setup(forgotten());
    await user.click(screen.getByRole('link', { name: 'Seguir' }));
    expect(screen.getByRole('link', { name: 'Volver a Hoy' })).toBeInTheDocument();
  });

  it('offers to discard one with no sets, and asks first', async () => {
    const { rest, user } = await setup(forgotten([]));
    expect(screen.getByText('Empezado: domingo, 10 de enero, 17:30. No tiene series.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Terminar' })).not.toBeInTheDocument();
    await user.click(button('Descartar'));
    expect(storedWorkouts(rest)[0]!.discarded).toBe(false);
    await user.click(sheet().getByRole('button', { name: 'Descartar' }));
    await vi.waitFor(() => expect(storedWorkouts(rest)[0]!.discarded).toBe(true));
    expect(button('Empezar')).toBeInTheDocument();
  });

  /** What another tab noted this morning: written on the phone, this screen not told yet. */
  function notedElsewhere(done: ReturnType<typeof sets>) {
    const body: Workout = {
      id: 'w1',
      sessionId: 'push',
      sessionName: 'Empuje',
      date: '2027-01-10',
      startedAt: new Date(2027, 0, 10, 17, 30).toISOString(),
      finishedAt: null,
      discarded: false,
      weekPlan: ['push'],
      feeling: null,
      note: '',
      exercises: [
        {
          id: 'of-press',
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
          done: done.map(({ done_at, ...set }) => ({ ...set, unit: 'lb', doneAt: done_at })),
        },
      ],
    };
    createOutbox('user-a', () => {}).put({ kind: 'workout', id: 'w1', body, base: 'op-1' });
  }
  const onPhone = () => createOutbox('user-a', () => {}).get('workout', 'w1')!.body as Workout;
  const thisMorning = () => sets(1, 100, 10, new Date(2027, 0, 11, 11, 0).toISOString());

  it('does not discard one that has a set by the time it is confirmed', async () => {
    const { user } = await setup(forgotten([]));
    await user.click(button('Descartar'));
    notedElsewhere(thisMorning());
    await user.click(sheet().getByRole('button', { name: 'Descartar' }));
    expect(onPhone()).toMatchObject({ discarded: false });
  });

  it('closes the question once a set arrives', async () => {
    const { user } = await setup(forgotten([]));
    await user.click(button('Descartar'));
    await act(async () => {
      notedElsewhere(sets(1, 100, 10, lastSet));
      window.dispatchEvent(new StorageEvent('storage', { key: 'entreno:out:user-a:workout:w1', newValue: 'x' }));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('finishes at the last set there is by the tap, not at the one on screen', async () => {
    const { user } = await setup(forgotten());
    const later = new Date(2027, 0, 10, 19, 0).toISOString();
    notedElsewhere([...sets(1, 100, 10, lastSet), ...sets(1, 100, 10, later)]);
    await user.click(button('Terminar'));
    expect(onPhone().finishedAt).toBe(later);
  });

  it('is left open when it is no longer forgotten by the tap', async () => {
    const { user } = await setup(forgotten());
    notedElsewhere([...sets(1, 100, 10, lastSet), ...thisMorning()]);
    await user.click(button('Terminar'));
    expect(onPhone().finishedAt).toBeNull();
  });

  it('is not one until 12 hours have passed', async () => {
    at(11, 6, 0);
    await setup(forgotten());
    expect(screen.getByRole('link', { name: 'Continuar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Terminar' })).not.toBeInTheDocument();
    at(11, 6, 6);
    comeBack();
    expect(await screen.findByRole('button', { name: 'Terminar' })).toBeInTheDocument();
  });
});

function clickStamped(element: Element, timeStamp: number) {
  const event = createEvent.click(element);
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  fireEvent(element, event);
}

/** Past the time in which a second tap is taken for the same one. */
const later = () => vi.setSystemTime(Date.now() + 500);
const check = (name: string) => screen.getByRole('checkbox', { name: `Marcar ${name} como hecho` });
const row = (i: number) => exercises().getAllByRole('listitem')[i]!;
const storedExercises = (rest: ReturnType<typeof createFakeRest>) =>
  storedWorkouts(rest).find((w) => !w.finished_at)!.exercises as { exercise_id: string; checked_at: string | null; done: Record<string, unknown>[] }[];
const lastPress = () =>
  finishedOn(4, { exercises: [performed('press', sets(3, 100, 10, '2027-01-04T14:00:00Z'))] });

describe('checking exercises off', () => {
  it('starts the workout with the first one, without leaving Hoy', async () => {
    const { rest, user } = await setup({ ...data(), ent_workouts: [lastPress()] });
    expect(check('Press de banca')).not.toBeChecked();
    await user.click(check('Press de banca'));
    expect(check('Press de banca')).toBeChecked();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Hoy');
    expect(screen.getByRole('link', { name: 'Continuar' })).toBeInTheDocument();
    expect(row(0)).toHaveClass('done');
    expect(row(1)).toHaveAttribute('aria-current', 'step');
    await vi.waitFor(() => expect(storedExercises(rest)[0]!.done).toHaveLength(3));
    const [press] = storedExercises(rest);
    expect(press!.checked_at).toBe(new Date(2027, 0, 11, 12, 0).toISOString());
    expect(press!.done[0]).toMatchObject({ weight: 100, unit: 'lb', reps: 10, done_at: press!.checked_at });
  });

  it('unchecks only what the check noted', async () => {
    const mine = sets(1, 90, 9, new Date(2027, 0, 11, 11, 30).toISOString());
    const { rest, user } = await setup({
      ...data(),
      ent_workouts: [lastPress(), serverWorkout({ exercises: [performed('press', mine)] })],
    });
    expect(row(0)).toHaveTextContent('1 de 3 hechas');
    await user.click(check('Press de banca'));
    later();
    await user.click(check('Press de banca'));
    expect(check('Press de banca')).not.toBeChecked();
    await vi.waitFor(() => expect(storedWorkouts(rest).find((w) => w.id === 'w1')!.op).not.toBe('op-1'));
    await vi.waitFor(() => {
      const [press] = storedWorkouts(rest).find((w) => w.id === 'w1')!.exercises as { done: unknown[]; checked_at: null }[];
      expect(press).toMatchObject({ checked_at: null, done: mine });
    });
  });

  it('notes no sets for a weight not known yet', async () => {
    const { rest, user } = await setup();
    await user.click(check('Press de banca'));
    expect(check('Press de banca')).toBeChecked();
    await vi.waitFor(() => expect(storedExercises(rest)[0]!.checked_at).not.toBeNull());
    expect(storedExercises(rest)[0]!.done).toEqual([]);
  });

  it('notes the sets of one done with the body alone', async () => {
    const seed = data();
    seed.ent_exercises[1] = exerciseRow('plank', 'Plancha', { measure: 'seconds', equipment: 'bodyweight' });
    const { rest, user } = await setup(seed);
    await user.click(check('Plancha'));
    await vi.waitFor(() => expect(storedExercises(rest)[1]!.done).toHaveLength(3));
    expect(storedExercises(rest)[1]!.done[0]).toMatchObject({ weight: null, reps: 30 });
  });

  it('counts a double tap once, going by when each was made and not by when it is handled', async () => {
    const { user } = await setup();
    const first = Date.now();
    await user.click(check('Press de banca'));
    // The first one held the page: the second, 200 ms after it, is handled a second later.
    later();
    later();
    clickStamped(check('Press de banca'), first + 200);
    expect(check('Press de banca')).toBeChecked();
    clickStamped(check('Press de banca'), first + 600);
    expect(check('Press de banca')).not.toBeChecked();
  });

  it('takes the weight of the last set done today', async () => {
    const mine = sets(1, 90, 12, new Date(2027, 0, 11, 11, 30).toISOString());
    const { rest, user } = await setup({
      ...data(),
      ent_workouts: [lastPress(), serverWorkout({ exercises: [performed('press', mine)] })],
    });
    await user.click(check('Press de banca'));
    const open = () => storedWorkouts(rest).find((w) => w.id === 'w1')!.exercises as { done: { weight: number }[] }[];
    await vi.waitFor(() => expect(open()[0]!.done.map((s) => s.weight)).toEqual([90, 90, 90]));
  });

  it('adds the rest at the weight of the first set, the first time', async () => {
    const mine = sets(1, 60, 10, new Date(2027, 0, 11, 11, 30).toISOString());
    const { rest, user } = await setup({ ...data(), ent_workouts: [serverWorkout({ exercises: [performed('press', mine)] })] });
    await user.click(check('Press de banca'));
    await vi.waitFor(() => expect(storedExercises(rest)[0]!.done.map((s) => s.weight)).toEqual([60, 60, 60]));
  });

  it('leaves nothing open after unchecking the only check', async () => {
    const { rest, user } = await setup();
    await user.click(check('Press de banca'));
    later();
    await user.click(check('Press de banca'));
    expect(check('Press de banca')).not.toBeChecked();
    expect(button('Empezar')).toBeInTheDocument();
    expect(screen.queryByText('Sin terminar')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(storedWorkouts(rest)[0]).toMatchObject({ discarded: true }));
  });

  it('offers no check once the session of today is finished, and shows what was done', async () => {
    const done = sets(3, 100, 10, new Date(2027, 0, 11, 10, 0).toISOString());
    await setup({ ...data(), ent_workouts: [finishedOn(11, { exercises: [performed('press', done)] })] });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(row(0)).toHaveClass('done');
    expect(row(0)).toHaveTextContent('Hecho');
    expect(row(1)).not.toHaveClass('done');
    expect(button('Entrenar otra vez')).toBeInTheDocument();
  });

  it('keeps the focus on the check that was tapped', async () => {
    const { user } = await setup();
    await user.click(check('Plancha'));
    expect(check('Plancha')).toHaveFocus();
    later();
    await user.click(check('Plancha'));
    expect(check('Plancha')).toHaveFocus();
  });

  it('does not fail on an exercise the data does not have', async () => {
    const { user } = await setup({ ...data(), ent_workouts: [serverWorkout({ exercises: [performed('gone')] })] });
    expect(row(0)).toHaveTextContent('Ejercicio que ya no está');
    await user.click(check('Ejercicio que ya no está'));
    expect(check('Ejercicio que ya no está')).toBeChecked();
  });

  it('works without a connection', async () => {
    const { rest, user } = await setup();
    await setOnline(rest, false);
    await user.click(check('Zancada'));
    expect(check('Zancada')).toBeChecked();
    expect(storedWorkouts(rest)).toHaveLength(0);
    await setOnline(rest, true);
    await vi.waitFor(() => expect(storedExercises(rest)[2]!.checked_at).not.toBeNull());
  });

  it('opens one completed by its sets in training instead of unchecking it', async () => {
    const all = sets(3, 100, 10, new Date(2027, 0, 11, 11, 30).toISOString());
    const { user } = await setup({ ...data(), ent_workouts: [serverWorkout({ exercises: [performed('press', all)] })] });
    expect(screen.queryByRole('checkbox', { name: /Press de banca/ })).not.toBeInTheDocument();
    expect(row(0)).toHaveClass('done');
    await user.click(screen.getByRole('link', { name: /Press de banca.*hecho/ }));
    expect(screen.getByRole('link', { name: 'Volver a Hoy' })).toBeInTheDocument();
  });

  it('turns the main button into Terminar entreno when all are done', async () => {
    const { user } = await setup();
    for (const name of ['Press de banca', 'Plancha', 'Zancada']) await user.click(check(name));
    expect(screen.queryByRole('link', { name: 'Terminar entreno' })).not.toBeInTheDocument();
    await user.click(check('Paseo del granjero'));
    expect(screen.getByRole('link', { name: 'Terminar entreno' })).toHaveAttribute('href', '/entrenar');
    expect(screen.queryByRole('link', { name: 'Continuar' })).not.toBeInTheDocument();
  });

  it('marks the one after the last checked as next', async () => {
    const { user } = await setup();
    await user.click(check('Zancada'));
    expect(row(3)).toHaveAttribute('aria-current', 'step');
    expect(row(0)).not.toHaveAttribute('aria-current');
  });

  it('shows the exercises of the open workout, not of the routine', async () => {
    await setup({ ...data(), ent_workouts: [serverWorkout()] });
    expect(exercises().getAllByRole('listitem')).toHaveLength(1);
  });

  it('counts as noted for a forgotten workout', async () => {
    const checked = new Date(2027, 0, 10, 18, 5).toISOString();
    const { rest, user } = await setup({
      ...data(),
      ent_workouts: [
        serverWorkout({
          date: '2027-01-10',
          started_at: new Date(2027, 0, 10, 17, 30).toISOString(),
          exercises: [{ ...performed('press'), checked_at: checked }],
        }),
      ],
    });
    expect(screen.getByText('Último ejercicio marcado: domingo, 10 de enero, 18:05.')).toBeInTheDocument();
    await user.click(button('Terminar'));
    await vi.waitFor(() => expect(storedWorkouts(rest)[0]!.finished_at).toBe(checked));
  });
});

describe('the date of today', () => {
  beforeEach(() => vi.useFakeTimers());

  it('changes at midnight by itself, and again the next night', () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 30));
    const { result, unmount } = renderHook(useToday);
    act(() => void vi.advanceTimersByTime(29_000));
    expect(result.current.getDate()).toBe(31);
    act(() => void vi.advanceTimersByTime(1_000));
    expect(result.current.toDateString()).toBe(new Date(2027, 0, 1).toDateString());
    act(() => void vi.advanceTimersByTime(24 * 60 * 60 * 1000));
    expect(result.current.getDate()).toBe(2);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stays the same object while the day does', () => {
    at(11, 8);
    const { result } = renderHook(useToday);
    const first = result.current;
    at(11, 20);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current).toBe(first);
  });
});

describe('a tap as Hoy appears', () => {
  const current = () => createOutbox('user-a', () => {}).list();

  it('does not start a workout, as the second of a double tap would', async () => {
    const rest = createFakeRest(data());
    render(<App config={config} client={{ ...createFakeAuth(session).client, ...rest.client }} />);
    await screen.findByRole('navigation');
    const user = userEvent.setup();
    at(11, 12, 0, 0, 399);
    await user.click(button('Empezar'));
    expect(current()).toEqual([]);
    expect(window.location.pathname).toBe('/');
    at(11, 12, 0, 0, 400);
    await user.click(button('Empezar'));
    expect(window.location.pathname).toBe('/entrenar');
  });
});

describe('a workout of an earlier day', () => {
  /** On Tuesday, to note the Empuje of Monday. */
  async function openSheet(seed?: Seed) {
    at(12, 9);
    const all = await setup(seed);
    await all.user.click(button('Anotar un día anterior'));
    return all;
  }
  const typeDate = (value: string) => fireEvent.change(sheet().getByLabelText('Fecha'), { target: { value } });

  it('proposes yesterday, with the session of that day first', async () => {
    await openSheet();
    expect(sheet().getByLabelText('Fecha')).toHaveValue('2027-01-11');
    expect(sheet().getByLabelText('Fecha')).toHaveAttribute('max', '2027-01-11');
    // Without the one that has no exercises.
    expect(sheet().getAllByRole('listitem').map((row) => row.textContent)).toEqual(['EmpujeTocaba ese día']);
    typeDate('2027-01-10');
    expect(sheet().getByRole('listitem')).toHaveTextContent('Empuje4 ejercicios');
  });

  it('is noted, finished and shown on its day', async () => {
    const { rest, user } = await openSheet();
    await user.click(sheet().getByRole('button', { name: /Empuje/ }));
    await screen.findByRole('heading', { level: 1, name: 'Press de banca' });
    expect(screen.getByText('Ayer')).toBeInTheDocument();
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Peso en libras'), { target: { value: '100' } });
    vi.setSystemTime(Date.now() + 1000);
    await user.click(button('Serie hecha'));
    // No rest is counted for what was done another day.
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Terminar' }));
    expect(await screen.findByText('Día')).toBeInTheDocument();
    expect(screen.queryByText('Duración')).not.toBeInTheDocument();
    vi.setSystemTime(Date.now() + 1000);
    await user.click(button('Listo'));

    expect(await screen.findByText('Entreno guardado. Empuje: ayer.')).toBeInTheDocument();
    expect(days()[0]).toBe('Lunes: Empuje, entrenado');
    expect(days()[1]).toBe('Martes, hoy: Suave');
    const noon = new Date(2027, 0, 11, 12).toISOString();
    await vi.waitFor(() =>
      expect(storedWorkouts(rest)).toMatchObject([{ date: '2027-01-11', started_at: noon, finished_at: noon }]),
    );
  });

  it('is not taken for a forgotten one, and says its day on Hoy', async () => {
    const { user } = await openSheet();
    await user.click(sheet().getByRole('button', { name: /Empuje/ }));
    await user.click(await screen.findByRole('link', { name: 'Volver a Hoy' }));
    expect(await screen.findByText('Ayer · Sin terminar')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continuar' })).toBeInTheDocument();
    // One at a time: it is not offered while there is one open.
    expect(screen.queryByRole('button', { name: 'Anotar un día anterior' })).not.toBeInTheDocument();
  });

  it.each([
    ['2027-01-12', 'Elige un día anterior a hoy.'],
    ['', 'Elige una fecha de hoy o anterior.'],
    ['2026-01-01', 'Elige una fecha de los últimos 59 días.'],
  ])('refuses the date "%s"', async (date, message) => {
    const { user, rest } = await openSheet();
    typeDate(date);
    await user.click(sheet().getByRole('button', { name: /Empuje/ }));
    expect(sheet().getByRole('alert')).toHaveTextContent(message);
    expect(sheet().getByLabelText('Fecha')).toHaveFocus();
    expect(storedWorkouts(rest) ?? []).toHaveLength(0);
  });

  it('says when that session is already noted that day', async () => {
    await openSheet({ ...data(), ent_workouts: [finishedOn(11)] } as Seed);
    expect(sheet().getByRole('listitem')).toHaveTextContent('Tocaba ese día · Ya anotada ese día');
  });
});

it('ignores a tap on a check immediately after Listo',async()=>{
  window.history.replaceState({usr:{fromFinish:true},key:'done',idx:0},'','/');
  const rest=createFakeRest(data());
  render(<App config={config} client={{...createFakeAuth(session).client,...rest.client}}/>);
  await screen.findByRole('navigation');
  await userEvent.setup().click(check('Press de banca'));
  expect(check('Press de banca')).not.toBeChecked();
  later();
  await userEvent.setup().click(check('Press de banca'));
  expect(check('Press de banca')).toBeChecked();
});
