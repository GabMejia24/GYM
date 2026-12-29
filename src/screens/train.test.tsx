import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { deviceId } from '@/offline/deviceStore';
import { createOutbox } from '@/offline/outbox';
import { emptyDevice, refuseToSave } from '@/offline/testData';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';
import { setOnline } from '@/test/phone';
import { stripLabel } from '@/training/setText';
import type { Workout } from '@/training/types';

vi.mock('@/training/setText', async (original) => {
  const real = await original<typeof import('@/training/setText')>();
  return { ...real, stripLabel: vi.fn(real.stripLabel) };
});

const config = { ok: true, url: 'https://example.supabase.co', key: 'test-key' } as const;

const planned = (id: string, exercise_id: string, extra: Record<string, unknown> = {}) => ({
  id,
  exercise_id,
  measure: 'reps',
  per_side: false,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  skipped: false,
  checked_at: null,
  note: '',
  done: [] as Record<string, unknown>[],
  ...extra,
});

const set = (id: string, weight: number | null, unit: 'lb' | 'kg', reps: number) => ({
  id,
  weight,
  unit,
  reps,
  rir: null,
  done_at: new Date(2027, 0, 11, 11, 30).toISOString(),
});

/** The sets of the last time, in a workout finished a week before. */
const lastWeek = (exercises: ReturnType<typeof planned>[]) => ({
  id: 'last',
  device: 'other-phone',
  op: 'op-last',
  session_id: 'push',
  session_name: 'Empuje',
  date: '2027-01-04',
  started_at: new Date(2027, 0, 4, 10).toISOString(),
  finished_at: new Date(2027, 0, 4, 11).toISOString() as string | null,
  discarded: false,
  week_plan: ['push'],
  feeling: null,
  note: '',
  exercises,
});

const openWorkout = (exercises: ReturnType<typeof planned>[]) => ({
  ...lastWeek(exercises),
  id: 'w1',
  device: deviceId(),
  op: 'op-1',
  date: '2027-01-11',
  started_at: new Date(2027, 0, 11, 11, 0).toISOString(),
  finished_at: null,
});

const PRESS = () => planned('we-press', 'press');
const CURL = () => planned('we-curl', 'curl', { sets: 2 });

const before = () =>
  lastWeek([
    planned('a', 'press', { done: [set('a1', 100, 'lb', 10), set('a2', 100, 'lb', 9), set('a3', 100, 'lb', 8)] }),
    planned('b', 'curl', { done: [set('b1', 20, 'lb', 11), set('b2', 20, 'lb', 10)] }),
  ]);

type Options = { exercises?: ReturnType<typeof planned>[]; history?: boolean; unit?: 'lb' | 'kg' };

function data({ exercises = [PRESS(), CURL()], history = true, unit = 'lb' }: Options = {}) {
  return {
    ent_settings: [{ unit, rest_seconds: 90 }],
    ent_exercises: [
      exerciseRow('press', 'Press de banca', { is_basic: true }),
      exerciseRow('curl', 'Curl martillo', { equipment: 'dumbbell' }),
      exerciseRow('plank', 'Plancha', { equipment: 'bodyweight', measure: 'seconds' }),
      exerciseRow('carry', 'Paseo del granjero', { measure: 'meters' }),
      exerciseRow('lunge', 'Zancada', { equipment: 'dumbbell', per_side: true }),
    ],
    ent_sessions: [{ id: 'push', name: 'Empuje', optional: false, archived_at: null }],
    ent_session_items: [],
    ent_week: [{ weekday: 1, session_id: 'push' }],
    ent_workouts: [...(history ? [before()] : []), openWorkout(exercises)],
  };
}

async function setup(options: Options = {}, rest = createFakeRest(data(options))) {
  document.title = '';
  const view = render(<App config={config} client={{ ...createFakeAuth(session).client, ...rest.client }} />);
  await screen.findByRole('group', { name: 'Ejercicios' });
  // The effects of the screen, such as its focus, may run just after it shows. The title is one of them.
  await waitFor(() => expect(document.title).toBe('Empuje · Mi entreno'));
  return { rest, view, user: userEvent.setup() };
}

/** Far enough from the tap before it not to be taken for a double one. */
const later = (ms = 1000) => vi.setSystemTime(Date.now() + ms);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const exerciseName = () => screen.getByRole('heading', { level: 1 }).textContent;
const weight = () => screen.getByRole('textbox', { name: /Peso|Lastre/ });
const reps = () => screen.getByRole('textbox', { name: /^(Repeticiones|Segundos|Metros)/ });
const rows = () => within(screen.getByRole('list', { name: 'Series' })).getAllByRole('listitem');
const strip = () => within(screen.getByRole('group', { name: 'Ejercicios' }));
const stored = () =>
  createOutbox('user-a', () => {}).list().find((doc) => doc.id === 'w1')?.body as Workout | undefined;
const done = (place = 0) => stored()?.exercises[place]!.done ?? [];
const restSaved = () => JSON.parse(localStorage.getItem('entreno:rest:user-a') ?? 'null') as { end: number } | null;
const restLeft = () => Math.round((restSaved()!.end - Date.now()) / 1000);

type User = ReturnType<typeof userEvent.setup>;

async function tap(user: User, name: string | RegExp = 'Serie hecha') {
  later();
  await user.click(button(name));
}

function clickStamped(element: Element, timeStamp: number) {
  const event = createEvent.click(element);
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  fireEvent(element, event);
}

async function type(user: User, field: HTMLElement, text: string) {
  await user.click(field);
  if (text) await user.keyboard(text);
  else await user.keyboard('{Backspace}');
}

beforeEach(() => {
  emptyDevice();
  window.history.replaceState(null, '', '/entrenar');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 11, 12, 0));
  // As newer browsers answer it, which an effect must not hand back to React.
  vi.spyOn(window, 'scrollTo').mockImplementation(() => Promise.resolve() as unknown as void);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('noting a set', () => {
  it('one tap notes the planned one, starts the rest and shows set 2', async () => {
    const { user } = await setup();
    expect(exerciseName()).toBe('Press de banca');
    expect(weight()).toHaveValue('100');
    expect(reps()).toHaveValue('10');
    expect(screen.getByText('Serie 1 de 3')).toBeInTheDocument();
    expect(screen.getByText('Meta: 8 a 12')).toBeInTheDocument();
    expect(screen.getByText('Última vez: 100 lb × 10, 9, 8')).toBeInTheDocument();

    await tap(user);

    expect(done()).toMatchObject([{ weight: 100, unit: 'lb', reps: 10, rir: null }]);
    expect(screen.getByText('Serie 2 de 3')).toBeInTheDocument();
    expect(reps()).toHaveValue('9');
    expect(restLeft()).toBe(90);
    expect(screen.getByRole('timer', { name: 'Descanso' })).toHaveTextContent('1:30');
    expect(screen.getByText('Serie 1 de 3 guardada.')).toBeInTheDocument();
  });

  it('counts a double tap once, and a later tap again', async () => {
    const { user } = await setup();
    await tap(user);
    later(200);
    await user.click(button('Serie hecha'));
    expect(done()).toHaveLength(1);
    later(400);
    await user.click(button('Serie hecha'));
    expect(done()).toHaveLength(2);
  });

  it('goes by when each tap was made, not by when it is handled', async () => {
    await setup();
    const first = Date.now();
    clickStamped(button('Serie hecha'), first);
    // The first one held the page: the second, 200 ms after it, is handled a second later.
    later();
    clickStamped(button('Serie hecha'), first + 200);
    expect(done()).toHaveLength(1);
    clickStamped(button('Serie hecha'), first + 600);
    expect(done()).toHaveLength(2);
  });

  it('keeps the set without a connection and after a reload', async () => {
    const { user, rest, view } = await setup();
    await setOnline(rest, false);
    await tap(user);
    expect(done()).toHaveLength(1);
    view.unmount();
    await setup({}, rest);
    expect(screen.getByText('Serie 2 de 3')).toBeInTheDocument();
    await setOnline(rest, true);
    await vi.waitFor(() => {
      const sent = rest.tables.ent_workouts.find((w) => w.id === 'w1')!.exercises as { done: unknown[] }[];
      expect(sent[0]!.done).toHaveLength(1);
    });
  });

  it('warns when the phone is not keeping what is noted', async () => {
    const { user, rest } = await setup();
    // Once sent, it is no longer only in memory.
    await setOnline(rest, false);
    refuseToSave();
    await tap(user);
    expect(screen.getByText(/Este teléfono no está guardando/)).toBeInTheDocument();
    expect(screen.getByText('Serie 2 de 3')).toBeInTheDocument();
  });

  it('says when it could not be noted, and shows no set', async () => {
    const { user } = await setup();
    // Finished meanwhile by another copy of the app, which this one has not heard of.
    createOutbox('user-a', () => {}).put({
      kind: 'workout',
      id: 'w1',
      body: {
        id: 'w1',
        sessionId: 'push',
        sessionName: 'Empuje',
        date: '2027-01-11',
        startedAt: new Date(2027, 0, 11, 11).toISOString(),
        finishedAt: new Date(2027, 0, 11, 11, 50).toISOString(),
        discarded: false,
        weekPlan: [],
        feeling: null,
        note: '',
        exercises: [],
      },
    });
    await tap(user);
    expect(screen.getByRole('alert')).toHaveTextContent('No se guardó');
    expect(screen.queryByText('Serie 2 de 3')).not.toBeInTheDocument();
    expect(restSaved()).toBeNull();
  });
});

describe('weights and repetitions', () => {
  it('asks for the weight the first time, and copies it to the other sets', async () => {
    const { user } = await setup({ history: false });
    expect(screen.getByText('Primera vez: pon el peso con el que empiezas.')).toBeInTheDocument();
    expect(weight()).toHaveValue('');
    await tap(user);
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe el peso primero.');
    expect(weight()).toHaveFocus();
    expect(stored()).toBeUndefined();

    await type(user, weight(), '95');
    expect(rows()[1]).toHaveTextContent('95 lb × 8');
    await tap(user);
    expect(done()).toMatchObject([{ weight: 95, reps: 8 }]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(weight()).toHaveValue('95');
    await tap(user);
    expect(done()[1]).toMatchObject({ weight: 95 });
  });

  it('copies a changed weight only to the sets not done', async () => {
    const { user } = await setup();
    await tap(user);
    await user.click(button('Más peso'));
    expect(weight()).toHaveValue('105');
    expect(rows()[0]).toHaveTextContent('100 lb × 10');
    expect(rows()[2]).toHaveTextContent('105 lb × 8');
    await tap(user);
    expect(weight()).toHaveValue('105');
    expect(done().map((s) => s.weight)).toEqual([100, 105]);
  });

  it('goes on with the weight and unit of the last set of today', async () => {
    const noted = planned('we-press', 'press', { done: [set('s1', 40, 'kg', 10)] });
    const { user } = await setup({ exercises: [noted] });
    expect(weight()).toHaveValue('88');
    await tap(user);
    expect(done()[1]).toMatchObject({ weight: 40, unit: 'kg' });
  });

  /** A last time whose sets got heavier. */
  const climbing = () => {
    const seed = data({ history: false });
    const done = [100, 110, 120].map((w, i) => set(`a${i}`, w, 'lb', 10));
    return createFakeRest({ ...seed, ent_workouts: [lastWeek([planned('a', 'press', { done })]), ...seed.ent_workouts] });
  };

  it('keeps the weight of each set of the last time, one tap each', async () => {
    const { user } = await setup({}, climbing());
    expect(rows()[2]).toHaveTextContent('120 lb × 10');
    await tap(user);
    expect(weight()).toHaveValue('110');
    await tap(user);
    await tap(user);
    expect(done().map((s) => s.weight)).toEqual([100, 110, 120]);
  });

  it('copies a weight of today that is not the planned one to the sets to come', async () => {
    const { user } = await setup({}, climbing());
    await user.click(button('Más peso'));
    await tap(user);
    expect(weight()).toHaveValue('105');
    expect(rows()[2]).toHaveTextContent('105 lb × 10');
    await tap(user);
    expect(done().map((s) => s.weight)).toEqual([105, 105]);
  });

  it('steps by what the unit and the exercise ask, and keeps the repetitions at 1 or more', async () => {
    const { user } = await setup({ unit: 'kg' });
    expect(weight()).toHaveValue('45.5');
    await user.click(button('Más peso'));
    expect(weight()).toHaveValue('48');
    await user.click(button('Menos peso'));
    await user.click(button('Menos peso'));
    expect(weight()).toHaveValue('43');
    await type(user, reps(), '1');
    await user.click(button('Menos repeticiones'));
    expect(reps()).toHaveValue('1');
    await user.click(button('Más repeticiones'));
    expect(reps()).toHaveValue('2');
  });

  it('counts two taps of a step in the same frame', async () => {
    await setup();
    act(() => {
      fireEvent.click(button('Más peso'));
      fireEvent.click(button('Más peso'));
    });
    expect(weight()).toHaveValue('110');
  });

  it('selects on focus, takes a comma and saves without leaving the field', async () => {
    const { user } = await setup();
    await user.click(weight());
    expect((weight() as HTMLInputElement).selectionStart).toBe(0);
    expect((weight() as HTMLInputElement).selectionEnd).toBe(3);
    await user.keyboard('42,5');
    later();
    fireEvent.click(button('Serie hecha'));
    expect(done()).toMatchObject([{ weight: 42.5 }]);
  });

  it.each([
    ['4x', '10', /Ese peso no vale/],
    ['', '10', /Escribe el peso primero/],
    ['100', '', /Escribe las repeticiones/],
    ['100', '0', /Escribe las repeticiones/],
    ['100', '2,5', /Escribe las repeticiones/],
  ])('refuses weight "%s" with repetitions "%s"', async (written, count, problem) => {
    const { user } = await setup();
    await type(user, weight(), written);
    await type(user, reps(), count);
    await tap(user);
    expect(screen.getByRole('alert')).toHaveTextContent(problem);
    expect(stored()).toBeUndefined();
    expect(restSaved()).toBeNull();
  });

  it('does not repeat in the sets to come a weight that is not one', async () => {
    const { user } = await setup();
    await type(user, weight(), '4x');
    expect(rows()[1]).toHaveTextContent('100 lb × 9');
    expect(screen.queryByText(/4x lb/)).not.toBeInTheDocument();
  });

  it('keeps what was typed while another exercise is looked at', async () => {
    const { user } = await setup();
    await type(user, weight(), '110');
    await type(user, reps(), '7');
    await user.click(strip().getByRole('button', { name: /Curl/ }));
    expect(weight()).toHaveValue('20');
    await user.click(strip().getByRole('button', { name: /Press/ }));
    expect(weight()).toHaveValue('110');
    expect(reps()).toHaveValue('7');
  });

  it('takes a body weight exercise with no weight', async () => {
    const plank = planned('we-plank', 'plank', { measure: 'seconds', reps_min: 30, reps_max: 60 });
    const { user } = await setup({ exercises: [plank], history: false });
    expect(weight()).toHaveAccessibleName('Lastre en libras, opcional');
    expect(reps()).toHaveAccessibleName('Segundos');
    await tap(user);
    expect(done()).toMatchObject([{ weight: null, reps: 30 }]);
    expect(rows()[0]).toHaveTextContent('30 segundos');
  });

  it('says meters and per side', async () => {
    const carry = planned('we-carry', 'carry', { measure: 'meters', reps_min: 30, reps_max: 40 });
    const lunge = planned('we-lunge', 'lunge', { per_side: true });
    const { user } = await setup({ exercises: [carry, lunge], history: false });
    expect(reps()).toHaveAccessibleName('Metros');
    expect(screen.getByText('Meta: 30 a 40 metros')).toBeInTheDocument();
    await user.click(strip().getByRole('button', { name: /Zancada/ }));
    expect(reps()).toHaveAccessibleName('Repeticiones por lado');
    expect(screen.getByText('Meta: 8 a 12 por lado')).toBeInTheDocument();
  });

  it('says when the weight goes up', async () => {
    const top = lastWeek([planned('a', 'press', { done: [1, 2, 3].map((n) => set(`a${n}`, 100, 'lb', 12)) })]);
    const seed = data({ history: false });
    await setup({}, createFakeRest({ ...seed, ent_workouts: [top, ...seed.ent_workouts] }));
    expect(screen.getByText(/Hoy subes a 105 lb\./)).toBeInTheDocument();
    expect(weight()).toHaveValue('105');
    expect(reps()).toHaveValue('8');
  });
});

describe('correcting a set', () => {
  const noted = () => planned('we-press', 'press', { done: [set('s1', 40, 'kg', 10)] });

  it('changes only what was changed: kilos stay kilos when shown in pounds', async () => {
    const { user } = await setup({ exercises: [noted()] });
    await user.click(button('Corregir serie 1: 88 lb × 10'));
    expect(weight()).toHaveValue('88');
    expect(screen.queryByRole('button', { name: 'Serie hecha' })).not.toBeInTheDocument();
    await user.click(button('Más repeticiones'));
    await tap(user, 'Guardar cambio');
    expect(done()).toMatchObject([{ id: 's1', weight: 40, unit: 'kg', reps: 11 }]);
    expect(restSaved()).toBeNull();
    expect(button('Serie hecha')).toBeInTheDocument();
  });

  it('writes weight and unit when the weight field is changed', async () => {
    const { user } = await setup({ exercises: [noted()] });
    await user.click(button(/Corregir serie 1/));
    await type(user, weight(), '90');
    await tap(user, 'Guardar cambio');
    expect(done()).toMatchObject([{ weight: 90, unit: 'lb', reps: 10 }]);
    expect(restSaved()).toBeNull();
  });

  it('removes a set, without another rest', async () => {
    const { user } = await setup({ exercises: [noted()] });
    await user.click(button(/Corregir serie 1/));
    await user.click(button('Quitar esta serie'));
    expect(done()).toEqual([]);
    expect(screen.getByText('Serie 1 de 3')).toBeInTheDocument();
    expect(restSaved()).toBeNull();
  });
});

describe('moving through the workout', () => {
  it('goes to the next exercise after the last set, and ends with Terminar sesión', async () => {
    const { user } = await setup();
    await tap(user);
    await tap(user);
    await tap(user);
    expect(exerciseName()).toBe('Curl martillo');
    expect(restLeft()).toBe(90);
    await tap(user);
    await tap(user);
    expect(restSaved()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Serie hecha' })).not.toBeInTheDocument();
    // A double tap on the last set does not end the workout.
    later(200);
    await user.click(button('Terminar sesión'));
    expect(window.location.pathname).toBe('/entrenar');
    await tap(user, 'Terminar sesión');
    expect(window.location.pathname).toBe('/entrenar/terminar');
    await user.click(button('Listo'));
    expect(window.location.pathname).toBe('/');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Hoy');
    expect(stored()!.finishedAt).not.toBeNull();
    expect(restSaved()).toBeNull();
    expect(Object.keys(localStorage).filter((key) => key.startsWith('entreno:train:'))).toEqual([]);
  });

  it('can go to any exercise, and the strip says how each stands', async () => {
    const press = planned('we-press', 'press', { done: [set('s1', 100, 'lb', 10), set('s2', 100, 'lb', 9)] });
    const curl = planned('we-curl', 'curl', { sets: 2, checked_at: new Date(2027, 0, 11, 11).toISOString() });
    const skipped = planned('we-lunge', 'lunge', { skipped: true, done: [set('s3', 20, 'lb', 8)] });
    const { user } = await setup({ exercises: [press, curl, skipped] });
    expect(strip().getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Press de banca, 2 de 3 series',
      'Curl martillo, hecho',
      'Zancada, 1 serie, saltado',
    ]);
    await user.click(strip().getByRole('button', { name: /Curl/ }));
    expect(exerciseName()).toBe('Curl martillo');
    expect(screen.getByText('Marcado como hecho. Puedes anotar sus series.')).toBeInTheDocument();
    await user.click(strip().getByRole('button', { name: /Press/ }));
    expect(exerciseName()).toBe('Press de banca');
    await user.click(strip().getByRole('button', { name: /Zancada/ }));
    expect(screen.getByText('Saltado hoy.')).toBeInTheDocument();
    expect(rows()).toHaveLength(1);
    expect(button(/Corregir serie 1/)).toBeInTheDocument();
  });

  const CHECKED = () => planned('we-curl', 'curl', { sets: 2, checked_at: new Date(2027, 0, 11, 11).toISOString() });

  it('takes the sets of one checked off with no weight, in place, and unchecking keeps them', async () => {
    const { user } = await setup({ exercises: [CHECKED(), PRESS()], history: false });
    await user.click(strip().getByRole('button', { name: /Curl/ }));
    await type(user, weight(), '25');
    await tap(user);
    expect(exerciseName()).toBe('Curl martillo');
    expect(restLeft()).toBe(90);
    await tap(user);
    expect(done()).toMatchObject([{ weight: 25 }, { weight: 25 }]);
    // With all its sets, on to the next.
    expect(exerciseName()).toBe('Press de banca');
    await user.click(screen.getByRole('link', { name: 'Volver a Hoy' }));
    await user.click(screen.getByRole('checkbox', { name: 'Marcar Curl martillo como hecho' }));
    expect(stored()!.exercises[0]!.checkedAt).toBeNull();
    expect(done()).toHaveLength(2);
  });

  it('rests after a set of one checked off, even when it is the last to do', async () => {
    const press = planned('we-press', 'press', { checked_at: new Date(2027, 0, 11, 11).toISOString() });
    const { user } = await setup({ exercises: [CHECKED(), press] });
    await user.click(strip().getByRole('button', { name: /Curl/ }));
    await tap(user);
    expect(restLeft()).toBe(90);
    expect(exerciseName()).toBe('Curl martillo');
  });

  it('opens at the first one not done', async () => {
    const press = planned('we-press', 'press', { checked_at: new Date(2027, 0, 11, 11).toISOString() });
    await setup({ exercises: [press, CURL()] });
    expect(exerciseName()).toBe('Curl martillo');
  });

  it('opens at the exercise asked for, only that time', async () => {
    window.history.replaceState({ usr: { exerciseId: 'we-curl' }, key: 'a', idx: 0 }, '', '/entrenar');
    const { user, view, rest } = await setup();
    expect(exerciseName()).toBe('Curl martillo');
    await user.click(strip().getByRole('button', { name: /Press/ }));
    view.unmount();
    await setup({}, rest);
    expect(exerciseName()).toBe('Press de banca');
  });

  it('comes back after a reload to the same exercise, with the rest that is left', async () => {
    const { user, view, rest } = await setup();
    await tap(user);
    await user.click(strip().getByRole('button', { name: /Curl/ }));
    view.unmount();
    later(30_000);
    await setup({}, rest);
    expect(exerciseName()).toBe('Curl martillo');
    expect(screen.getByRole('timer', { name: 'Descanso' })).toHaveTextContent('1:00');
  });

  it('stays at its place when the current exercise is gone', async () => {
    const { user, view, rest } = await setup();
    await user.click(strip().getByRole('button', { name: /Curl/ }));
    view.unmount();
    rest.tables.ent_workouts.splice(1, 1, openWorkout([PRESS(), planned('we-new', 'lunge')]));
    Object.keys(localStorage)
      .filter((key) => key.startsWith('entreno:data:'))
      .forEach((key) => localStorage.removeItem(key));
    await setup({}, rest);
    expect(exerciseName()).toBe('Zancada');
  });

  it('lets the rest be longer or skipped', async () => {
    const { user } = await setup();
    await tap(user);
    await user.click(button('+15 s'));
    expect(restLeft()).toBe(105);
    await user.click(button('Saltar'));
    expect(restSaved()).toBeNull();
    expect(screen.queryByRole('timer', { name: 'Descanso' })).not.toBeInTheDocument();
  });

  /** As on coming back to the app after that long: the timers of a locked phone stand still. */
  const sleep = (seconds: number) => {
    vi.setSystemTime(Date.now() + seconds * 1000);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
  };

  it('says that the rest ended, to the eye and to a screen reader', async () => {
    const { user } = await setup();
    await tap(user);
    sleep(91);
    expect(screen.getByText('Descanso terminado.')).toHaveAttribute('role', 'status');
    expect(await screen.findByText('Descanso terminado')).toBeInTheDocument();
  });

  it('does not say it of a rest that was skipped', async () => {
    const { user } = await setup();
    await tap(user);
    sleep(91);
    await tap(user);
    expect(screen.queryByText('Descanso terminado.')).not.toBeInTheDocument();
    await user.click(button('Saltar'));
    expect(screen.queryByText('Descanso terminado.')).not.toBeInTheDocument();
    expect(screen.queryByText('Descanso terminado')).not.toBeInTheDocument();
  });

  it('warns of the end of a rest on any screen', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    const { user } = await setup();
    await tap(user);
    await user.click(screen.getByRole('link', { name: 'Volver a Hoy' }));
    vibrate.mockClear();
    sleep(91);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Hoy');
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Descanso terminado.')).toBeInTheDocument();
    Reflect.deleteProperty(navigator, 'vibrate');
  });

  it('gets the sound ready after painting, with no tap', async () => {
    const made = vi.fn();
    vi.stubGlobal(
      'AudioContext',
      class {
        state = 'running';
        constructor() {
          made();
        }
      },
    );
    await setup();
    await vi.waitFor(() => expect(made).toHaveBeenCalledTimes(1));
    vi.unstubAllGlobals();
  });

  it('shows how long the workout has been going', async () => {
    await setup();
    expect(screen.getByRole('timer', { name: 'Tiempo de entreno' })).toHaveTextContent('1:00:00');
  });

  it('leads to Hoy, and to the end without finishing by itself', async () => {
    const { user } = await setup();
    await tap(user);
    expect(screen.getByRole('link', { name: 'Volver a Hoy' })).toHaveAttribute('href', '/');
    await user.click(screen.getByRole('link', { name: 'Terminar' }));
    expect(window.location.pathname).toBe('/entrenar/terminar');
    await user.click(screen.getByRole('link', { name: 'Seguir entrenando' }));
    expect(window.location.pathname).toBe('/entrenar');
    expect(stored()!.finishedAt).toBeNull();
  });

  it('discards at the end a workout with nothing noted', async () => {
    const { user } = await setup();
    await user.click(screen.getByRole('link', { name: 'Terminar' }));
    await user.click(button('Descartar entreno'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Descartar' }));
    expect(stored()!.discarded).toBe(true);
    expect(window.location.pathname).toBe('/');
  });
});

describe('only what changes', () => {
  it('noting a set does not paint the other exercises of the strip again', async () => {
    const { user } = await setup();
    vi.mocked(stripLabel).mockClear();
    await tap(user);
    const painted = new Set(vi.mocked(stripLabel).mock.calls.map(([name]) => name));
    expect([...painted]).toEqual(['Press de banca']);
  });
});

describe('the screen', () => {
  it('asks to stay on, again on coming back, and lets go on leaving', async () => {
    const release = vi.fn(() => Promise.resolve());
    const locks: { released: boolean; release: typeof release }[] = [];
    const request = vi.fn(() => {
      const lock = { released: false, release };
      locks.push(lock);
      return Promise.resolve(lock);
    });
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    const { user } = await setup();
    expect(request).toHaveBeenCalledTimes(1);
    // The browser lets go of it when the app is out of sight.
    locks[0]!.released = true;
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(request).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole('link', { name: 'Volver a Hoy' }));
    expect(release).toHaveBeenCalled();
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  let css = '';
  beforeAll(async () => {
    const fs = await vi.importActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('node:fs');
    css = fs.readFileSync('src/styles/training.css', 'utf8').replaceAll('\r', '');
  });

  it('never scrolls sideways while an exercise slides in', () => {
    expect(css).toMatch(/\.screen\.train \{[^}]*overflow-x: clip;/);
  });

  it('keeps the update notice away from training', () => {
    expect(css).toMatch(/html:has\(\.train\) \.update \{\s*display: none/);
  });
});

/** Another copy of the app finishes the workout; `heard`, this one is told of it. */
function finishElsewhere(heard = false) {
  createOutbox('user-a', () => {}).put({
    kind: 'workout',
    id: 'w1',
    body: {
      id: 'w1',
      sessionId: 'push',
      sessionName: 'Empuje',
      date: '2027-01-11',
      startedAt: new Date(2027, 0, 11, 11).toISOString(),
      finishedAt: new Date(2027, 0, 11, 11, 50).toISOString(),
      discarded: false,
      weekPlan: [],
      feeling: null,
      note: '',
      exercises: [],
    },
  });
  if (heard) act(() => void window.dispatchEvent(new StorageEvent('storage', { key: 'entreno:out:user-a:w1', newValue: '1' })));
}

describe('a workout that cannot go on as usual', () => {
  const noted = () => planned('we-press', 'press', { done: [set('s1', 100, 'lb', 10)] });

  it('shows an exercise that the data no longer has', async () => {
    await setup({ exercises: [planned('we-gone', 'gone'), PRESS()] });
    expect(exerciseName()).toBe('Ejercicio que ya no está');
    expect(strip().getByRole('button', { name: 'Ejercicio que ya no está, 0 de 3 series' })).toBeInTheDocument();
  });

  it.each(['Guardar cambio', 'Quitar esta serie'])('does not say "%s" was done when it was not', async (name) => {
    const { user } = await setup({ exercises: [noted()] });
    await user.click(button(/Corregir serie 1/));
    await user.click(button('Más repeticiones'));
    finishElsewhere();
    await tap(user, name);
    expect(screen.getByRole('alert')).toHaveTextContent('No se guardó');
    expect(screen.queryByText(/Serie (corregida|quitada)/)).not.toBeInTheDocument();
    // What was typed is still there.
    expect(reps()).toHaveValue('11');
  });

  it.each([
    ['Listo', [noted()]],
    ['Descartar entreno', [PRESS()]],
  ])('says at the end when "%s" did nothing', async (name, exercises) => {
    const { user } = await setup({ exercises });
    await user.click(screen.getByRole('link', { name: 'Terminar' }));
    finishElsewhere();
    await user.click(button(name));
    if (name === 'Descartar entreno') {
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Descartar' }));
    }
    expect(screen.getByRole('alert')).toHaveTextContent('No se guardó');
    expect(screen.getByRole('link', { name: 'Volver a Hoy' })).toBeInTheDocument();
  });

  it('warns at the end too when the phone is not keeping what is noted', async () => {
    const { user, rest } = await setup();
    await setOnline(rest, false);
    refuseToSave();
    await tap(user);
    await user.click(screen.getByRole('link', { name: 'Terminar' }));
    expect(screen.getByText(/Este teléfono no está guardando/)).toBeInTheDocument();
  });

  it('says on Hoy why the training screen was left', async () => {
    await setup();
    finishElsewhere(true);
    expect(window.location.pathname).toBe('/');
    expect(screen.getByText('El entreno se terminó o siguió en otro dispositivo.')).toBeInTheDocument();
  });

  it('says when the server has refused the workout', async () => {
    const { user, rest } = await setup();
    rest.fail('ent_save_workout', { code: 'P0001', message: 'not_found' });
    await tap(user);
    expect(await screen.findByText('Este entreno no se está enviando. Míralo en Hoy.')).toBeInTheDocument();
  });
});

describe('a correction left half typed', () => {
  it('is there on coming back to it, after another exercise or set', async () => {
    const press = planned('we-press', 'press', { done: [set('s1', 100, 'lb', 10), set('s2', 100, 'lb', 9)] });
    const curl = planned('we-curl', 'curl', { sets: 2, done: [set('s3', 20, 'lb', 8)] });
    const { user } = await setup({ exercises: [press, curl] });
    await user.click(button(/Corregir serie 1/));
    await type(user, weight(), '95');
    await user.click(strip().getByRole('button', { name: /Curl/ }));
    expect(weight()).toHaveValue('20');
    await user.click(strip().getByRole('button', { name: /Press/ }));
    expect(weight()).toHaveValue('95');

    await user.click(strip().getByRole('button', { name: /Curl/ }));
    await user.click(button(/Corregir serie 1/));
    await user.click(strip().getByRole('button', { name: /Press/ }));
    await user.click(button(/Corregir serie 2/));
    expect(weight()).toHaveValue('100');
    await user.click(button(/Corregir serie 1/));
    expect(weight()).toHaveValue('95');
    await tap(user, 'Guardar cambio');
    expect(done()[0]).toMatchObject({ weight: 95 });
    await user.click(button(/Corregir serie 1/));
    expect(weight()).toHaveValue('95');
  });
});

describe('focus and view', () => {
  const noted = () => planned('we-press', 'press', { done: [set('s1', 100, 'lb', 10)] });

  it('is on the heading on coming in, and at the end', async () => {
    const { user } = await setup();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    await user.click(screen.getByRole('link', { name: 'Terminar' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('goes to the title of the editor to correct, and to the main button after removing', async () => {
    const { user } = await setup({ exercises: [noted()] });
    await user.click(button(/Corregir serie 1/));
    expect(screen.getByRole('heading', { level: 2, name: 'Serie 1 de 3' })).toHaveFocus();
    await user.click(button('Quitar esta serie'));
    expect(button('Serie hecha')).toHaveFocus();
  });

  it('goes to the main button after skipping the rest and after Enter in a field', async () => {
    const { user } = await setup();
    await tap(user);
    await user.click(button('Saltar'));
    expect(button('Serie hecha')).toHaveFocus();
    await user.click(weight());
    await user.keyboard('{Enter}');
    expect(button('Serie hecha')).toHaveFocus();
    // The same press does not also press the button.
    expect(done()).toHaveLength(1);
  });

  it('takes a held Enter for one press', async () => {
    await setup();
    expect(fireEvent.keyDown(button('Serie hecha'), { key: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(button('Serie hecha'), { key: 'Enter' })).toBe(true);
  });

  it('brings the editor into view after noting and moving, not on coming in', async () => {
    const seen = vi.fn();
    Element.prototype.scrollIntoView = seen;
    const { user } = await setup();
    expect(seen).not.toHaveBeenCalled();
    await tap(user);
    expect(seen).toHaveBeenLastCalledWith({ block: 'nearest' });
    seen.mockClear();
    await user.click(strip().getByRole('button', { name: /Curl/ }));
    expect(seen).toHaveBeenCalledWith({ block: 'nearest' });
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });
});

describe('what Continuar opens', () => {
  it('is the exercise up next, not a finished one looked at before', async () => {
    const press = planned('we-press', 'press', { checked_at: new Date(2027, 0, 11, 11).toISOString() });
    const { user } = await setup({ exercises: [press, CURL()] });
    await user.click(strip().getByRole('button', { name: /Press/ }));
    await user.click(screen.getByRole('link', { name: 'Volver a Hoy' }));
    later();
    await user.click(screen.getByRole('link', { name: 'Continuar' }));
    expect(exerciseName()).toBe('Curl martillo');
  });

  it('is the one under way when nothing is kept', async () => {
    const curl = planned('we-curl', 'curl', { sets: 2, done: [set('s3', 20, 'lb', 8)] });
    await setup({ exercises: [PRESS(), curl] });
    expect(exerciseName()).toBe('Curl martillo');
  });
});

describe('where it comes back to', () => {
  const pressChecked = () => planned('we-press', 'press', { checked_at: new Date(2027, 0, 11, 11).toISOString() });
  const look = (user: User, name: RegExp) => user.click(strip().getByRole('button', { name }));
  const toHoy = (user: User) => user.click(screen.getByRole('link', { name: 'Volver a Hoy' }));

  it('is the same exercise after Continuar and a reload', async () => {
    const { user, view, rest } = await setup({ exercises: [pressChecked(), CURL()] });
    await look(user, /Press/);
    await toHoy(user);
    later();
    await user.click(screen.getByRole('link', { name: 'Continuar' }));
    expect(exerciseName()).toBe('Curl martillo');
    view.unmount();
    await setup({}, rest);
    expect(exerciseName()).toBe('Curl martillo');
  });

  it('is on Continuar the unfinished exercise that was chosen', async () => {
    const { user } = await setup();
    await look(user, /Curl/);
    await toHoy(user);
    later();
    await user.click(screen.getByRole('link', { name: 'Continuar' }));
    expect(exerciseName()).toBe('Curl martillo');
  });

  it('is on Seguir not a finished one looked at before', async () => {
    const { user } = await setup({ exercises: [pressChecked(), CURL()] });
    await look(user, /Press/);
    await toHoy(user);
    later(13 * 60 * 60 * 1000);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await user.click(screen.getByRole('link', { name: 'Seguir' }));
    expect(exerciseName()).toBe('Curl martillo');
  });

  it('is on Continuar aquí not a finished one looked at before', async () => {
    localStorage.setItem('entreno:train:user-a:w1', JSON.stringify({ id: 'we-press', place: 0, drafts: {} }));
    window.history.replaceState(null, '', '/');
    const seed = data({ exercises: [pressChecked(), CURL()] });
    seed.ent_workouts.at(-1)!.device = 'other-phone';
    const rest = createFakeRest(seed);
    render(<App config={config} client={{ ...createFakeAuth(session).client, ...rest.client }} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Continuar aquí' }));
    await user.click(button('Continuar en este teléfono'));
    expect(exerciseName()).toBe('Curl martillo');
  });
});

describe('the rest of a workout', () => {
  it('goes with it when it is closed elsewhere', async () => {
    const { user } = await setup();
    await tap(user);
    finishElsewhere(true);
    expect(restSaved()).toBeNull();
  });

  it('is said to have ended, to the eye too, when it did during a reload', async () => {
    const { user, view, rest } = await setup();
    await tap(user);
    view.unmount();
    later(91_000);
    await setup({}, rest);
    expect(await screen.findByText('Descanso terminado')).toBeInTheDocument();
    expect(screen.getByText('Descanso terminado.')).toHaveAttribute('role', 'status');
  });
});

const sheet = () => within(screen.getByRole('dialog'));
const openMore = (user: User) => user.click(button('Más'));
const press = (user: User, name: string | RegExp) => user.click(sheet().getByRole('button', { name }));
const noteField = () => sheet().getByRole('textbox', { name: 'Nota de hoy' });
const workoutSends = (rest: ReturnType<typeof createFakeRest>) =>
  rest.calls.filter((call) => call.name === 'ent_save_workout').length;
/** The routine as the server has it. */
const routine = (rest: ReturnType<typeof createFakeRest>) =>
  JSON.stringify([rest.tables.ent_sessions, rest.tables.ent_session_items, rest.tables.ent_week, rest.tables.ent_exercises]);
const names = () => stored()!.exercises.map((e) => [e.exerciseId, e.skipped, e.sets, e.done.length]);
const pressNoted = (reps = 10) => planned('we-press', 'press', { done: [set('s1', 100, 'lb', reps)] });

/** Three of the same muscle as the press and two of others. */
function library(options: Options = {}, extra: Record<string, unknown>[] = []) {
  const seed = data(options);
  return createFakeRest({
    ...seed,
    ent_exercises: [
      exerciseRow('press', 'Press de banca', { is_basic: true, note: 'Agarre algo más ancho que los hombros' }),
      exerciseRow('curl', 'Curl martillo', { equipment: 'dumbbell', muscle: 'biceps' }),
      exerciseRow('fly', 'Aperturas', { equipment: 'machine' }),
      exerciseRow('dips', 'Fondos', { equipment: 'bodyweight' }),
      exerciseRow('row', 'Remo con barra', { muscle: 'back' }),
      ...extra,
    ],
  });
}

describe('more: RIR', () => {
  it('goes on the last set done, and tapping it again takes it off', async () => {
    const { user } = await setup();
    await tap(user);
    await tap(user);
    await openMore(user);
    const rir = within(sheet().getByRole('group', { name: /RIR/ }));
    expect(rir.getAllByRole('button').map((b) => b.textContent)).toEqual(['0', '1', '2', '3', '4+']);
    await user.click(rir.getByRole('button', { name: '2' }));
    expect(done().map((s) => s.rir)).toEqual([null, 2]);
    expect(rir.getByRole('button', { name: '2' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(rir.getByRole('button', { name: '4+' }));
    expect(done()[1]!.rir).toBe(4);
    await user.click(rir.getByRole('button', { name: '4+' }));
    expect(done()[1]!.rir).toBeNull();
    expect(rir.getByRole('button', { name: '4+' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('waits for a set to be done', async () => {
    const { user } = await setup();
    await openMore(user);
    expect(sheet().getByRole('group', { name: /RIR/ })).toBeDisabled();
    expect(sheet().getByText('Anota una serie para marcar su RIR.')).toBeInTheDocument();
  });
});

describe('more: discs', () => {
  const at = async (lb: string, settings: Record<string, unknown> = {}) => {
    const rest = library({ history: false });
    Object.assign(rest.tables.ent_settings[0]!, settings);
    const { user } = await setup({}, rest);
    await type(user, weight(), lb);
    await openMore(user);
    return user;
  };

  it.each([
    ['140', '45 + 2.5 lb por lado, barra de 45'],
    ['45', 'Solo la barra'],
    ['47', 'Solo la barra. Faltan 1 por lado'],
    ['142', '45 + 2.5 lb por lado, barra de 45. Faltan 1 por lado'],
    ['40', 'Pesa menos que la barra, de 45 lb.'],
  ])('says for %s what to put on each side', async (lb, text) => {
    await at(lb);
    expect(sheet().getByText(text)).toBeInTheDocument();
  });

  it('asks for the weight first', async () => {
    await at('');
    expect(sheet().getByText('Escribe el peso para ver los discos.')).toBeInTheDocument();
  });

  it('goes by the bar and discs of the account', async () => {
    await at('105', { bar_lb: 35, plates_lb: [25, 10] });
    expect(sheet().getByText('25 + 10 lb por lado, barra de 35')).toBeInTheDocument();
  });

  it('is only for a bar', async () => {
    const { user } = await setup();
    await user.click(strip().getByRole('button', { name: /^Curl/ }));
    await openMore(user);
    expect(sheet().queryByText(/por lado|barra/)).not.toBeInTheDocument();
  });
});

describe('more: note', () => {
  it('shows the note of the exercise, which is not changed from here', async () => {
    const { user } = await setup({}, library());
    await openMore(user);
    expect(sheet().getByText('Agarre algo más ancho que los hombros')).toBeInTheDocument();
    expect(sheet().getAllByRole('textbox')).toEqual([noteField()]);
  });

  it('saves what is typed once it pauses, with one send', async () => {
    const { user, rest } = await setup();
    await openMore(user);
    const sent = workoutSends(rest);
    await user.type(noteField(), 'Banco tres');
    await vi.waitFor(() => expect(stored()?.exercises[0]!.note).toBe('Banco tres'), { timeout: 3000 });
    await vi.waitFor(() => expect(workoutSends(rest)).toBe(sent + 1));
    expect(noteField()).toHaveValue('Banco tres');
  });

  it('keeps it when the sheet closes at once', async () => {
    const { user } = await setup();
    await openMore(user);
    await user.type(noteField(), 'Banco tres');
    await press(user, 'Cerrar');
    expect(stored()!.exercises[0]!.note).toBe('Banco tres');
  });

  it('keeps it when the app is closed at once', async () => {
    const { user } = await setup();
    await openMore(user);
    await user.type(noteField(), 'Banco tres');
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(stored()!.exercises[0]!.note).toBe('Banco tres');
  });

  it('is put on the workout as it is by then', async () => {
    const { user } = await setup({ exercises: [pressNoted()] });
    await openMore(user);
    await user.type(noteField(), 'Banco tres');
    // Another copy of the app notes a set meanwhile.
    const outbox = createOutbox('user-a', () => {});
    outbox.put({ kind: 'workout', id: 'w1', body: workoutWith(2), base: 'op-1' });
    await press(user, 'Cerrar');
    expect(stored()!.exercises[0]).toMatchObject({ note: 'Banco tres' });
    expect(done()).toHaveLength(2);
  });

  it('stops at 500 characters and says so', async () => {
    const { user } = await setup();
    await openMore(user);
    expect(noteField()).toHaveAttribute('maxlength', '500');
    fireEvent.change(noteField(), { target: { value: 'x'.repeat(500) } });
    expect(sheet().getByText('Máximo 500 caracteres.')).toBeInTheDocument();
  });
});

/** The press of `w1` with so many sets, as another copy of the app would keep it. */
function workoutWith(sets: number): Workout {
  return {
    id: 'w1',
    sessionId: 'push',
    sessionName: 'Empuje',
    date: '2027-01-11',
    startedAt: new Date(2027, 0, 11, 11).toISOString(),
    finishedAt: null,
    discarded: false,
    weekPlan: ['push'],
    feeling: null,
    note: '',
    exercises: [
      {
        id: 'we-press',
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
        done: Array.from({ length: sets }, (_, i) => ({
          id: `s${i + 1}`,
          weight: 100,
          unit: 'lb' as const,
          reps: 10,
          rir: null,
          doneAt: new Date(2027, 0, 11, 11, 30 + i).toISOString(),
        })),
      },
    ],
  };
}

describe('more: swap, add and skip', () => {
  const listed = (name: string) =>
    within(sheet().getByRole('list', { name }))
      .getAllByRole('button')
      .map((b) => b.querySelector('.name')!.textContent);

  it('proposes first those of the same muscle, and searches', async () => {
    const { user } = await setup({}, library());
    await openMore(user);
    await press(user, 'Cambiar ejercicio');
    expect(sheet().getByRole('heading', { level: 2 })).toHaveFocus();
    expect(listed('Del mismo músculo: Pecho')).toEqual(['Aperturas', 'Fondos']);
    expect(listed('Otros')).toEqual(['Remo con barra']);
    await user.type(sheet().getByRole('searchbox', { name: 'Buscar ejercicio' }), 'espalda');
    expect(listed('Otros')).toEqual(['Remo con barra']);
    expect(sheet().queryByRole('list', { name: /mismo músculo/ })).not.toBeInTheDocument();
    await press(user, 'Volver');
    expect(sheet().getByRole('button', { name: 'Cambiar ejercicio' })).toBeInTheDocument();
  });

  it('swaps in place and shows the new one, for this workout only', async () => {
    const rest = library();
    const before = routine(rest);
    const { user } = await setup({}, rest);
    await openMore(user);
    await press(user, 'Cambiar ejercicio');
    await press(user, /Aperturas/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(exerciseName()).toBe('Aperturas');
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(names()).toEqual([
      ['fly', false, 3, 0],
      ['curl', false, 2, 0],
    ]);
    await vi.waitFor(() => expect(workoutSends(rest)).toBeGreaterThan(0));
    expect(routine(rest)).toBe(before);
  });

  it('keeps the sets done when swapping, and goes to what remains', async () => {
    const { user } = await setup({}, library({ exercises: [pressNoted(), CURL()] }));
    await openMore(user);
    await press(user, 'Cambiar ejercicio');
    await press(user, /Aperturas/);
    expect(exerciseName()).toBe('Aperturas');
    expect(screen.getByText('Serie 1 de 2')).toBeInTheDocument();
    expect(names()).toEqual([
      ['press', true, 3, 1],
      ['fly', false, 2, 0],
      ['curl', false, 2, 0],
    ]);
  });

  it('adds one that is not there yet, and goes to it', async () => {
    const rest = library();
    const before = routine(rest);
    const { user } = await setup({}, rest);
    await openMore(user);
    await press(user, 'Añadir ejercicio');
    expect(sheet().queryByRole('button', { name: /Curl martillo|Press de banca/ })).not.toBeInTheDocument();
    await press(user, /Remo con barra/);
    expect(exerciseName()).toBe('Remo con barra');
    expect(names().map(([id]) => id)).toEqual(['press', 'curl', 'row']);
    expect(routine(rest)).toBe(before);
  });

  it('stops at 30 exercises and says so', async () => {
    const many = Array.from({ length: 30 }, (_, i) => planned(`we-${i}`, 'press'));
    const { user } = await setup({}, library({ exercises: many }));
    await openMore(user);
    await press(user, 'Añadir ejercicio');
    expect(sheet().getByRole('alert')).toHaveTextContent('Un entreno admite hasta 30 ejercicios.');
    expect(sheet().queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('stops a swap that would add the 31st', async () => {
    const many = [pressNoted(), ...Array.from({ length: 29 }, (_, i) => planned(`we-${i}`, 'curl'))];
    const { user } = await setup({}, library({ exercises: many }));
    await user.click(strip().getAllByRole('button')[0]!);
    await openMore(user);
    await press(user, 'Cambiar ejercicio');
    expect(sheet().getByRole('alert')).toHaveTextContent('Un entreno admite hasta 30 ejercicios.');
  });

  it('skips for today, going on to the next, and can be undone', async () => {
    const rest = library();
    const before = routine(rest);
    const { user } = await setup({}, rest);
    await openMore(user);
    await press(user, 'Saltar hoy');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(exerciseName()).toBe('Curl martillo');
    expect(screen.getByText('Press de banca saltado. Sigue: Curl martillo.')).toBeInTheDocument();
    expect(stored()!.exercises[0]!.skipped).toBe(true);

    await user.click(strip().getByRole('button', { name: 'Press de banca, saltado' }));
    expect(screen.getByText('Saltado hoy.')).toBeInTheDocument();
    await openMore(user);
    await press(user, 'No saltar');
    expect(stored()!.exercises[0]!.skipped).toBe(false);
    expect(exerciseName()).toBe('Press de banca');
    expect(screen.getByText('Serie 1 de 3')).toBeInTheDocument();
    expect(routine(rest)).toBe(before);
  });

  it('says when a change could not be saved', async () => {
    const { user } = await setup();
    await openMore(user);
    finishElsewhere();
    await press(user, 'Saltar hoy');
    expect(screen.getByRole('alert')).toHaveTextContent('No se guardó');
  });
});

/** What another copy of the app leaves stored; `heard`, this one is told of it. */
function keptElsewhere(body: Workout, heard = false) {
  createOutbox('user-a', () => {}).put({ kind: 'workout', id: 'w1', body, base: 'op-1' });
  if (heard) act(() => void window.dispatchEvent(new StorageEvent('storage', { key: 'entreno:out:user-a:w1', newValue: '1' })));
}

describe('after the review', () => {
  it.each(['Guardar cambio', 'Quitar esta serie'])(
    'says nothing of "%s" for a set another copy has removed',
    async (name) => {
      const { user } = await setup({ exercises: [pressNoted()] });
      await user.click(button(/Corregir serie 1/));
      if (name === 'Guardar cambio') await user.click(button('Más repeticiones'));
      keptElsewhere(workoutWith(0));
      await tap(user, name);
      expect(screen.queryByText(/Serie (corregida|quitada)/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Guardar cambio' })).not.toBeInTheDocument();
    },
  );

  it('keeps today’s note when swapping an exercise with no sets', async () => {
    const { user } = await setup({}, library());
    await openMore(user);
    await user.type(noteField(), 'Banco tres');
    await press(user, 'Cambiar ejercicio');
    await press(user, /Aperturas/);
    expect(stored()!.exercises[0]).toMatchObject({ exerciseId: 'press', skipped: true, note: 'Banco tres' });
    expect(stored()!.exercises[1]).toMatchObject({ exerciseId: 'fly', sets: 3, note: '' });
    expect(exerciseName()).toBe('Aperturas');
  });

  it('counts the one a note keeps in the limit of 30', async () => {
    const noted = planned('we-press', 'press', { note: 'Banco tres' });
    const many = [noted, ...Array.from({ length: 29 }, (_, i) => planned(`we-${i}`, 'curl'))];
    const { user } = await setup({}, library({ exercises: many }));
    await user.click(strip().getAllByRole('button')[0]!);
    await openMore(user);
    await press(user, 'Cambiar ejercicio');
    expect(sheet().getByRole('alert')).toHaveTextContent('Un entreno admite hasta 30 ejercicios.');
  });

  it.each([
    ['skipping', [], 'Saltar hoy'],
    // A body weight one, which a tap notes with nothing typed.
    ['swapping', ['Cambiar ejercicio'], /Fondos/],
    ['adding', ['Añadir ejercicio'], /Fondos/],
  ] as const)('takes the second tap of a double tap when %s for no set', async (_, path, last) => {
    const { user } = await setup({}, library());
    await openMore(user);
    for (const name of path) await press(user, name);
    later();
    await press(user, last);
    later(200);
    await user.click(button('Serie hecha'));
    expect(stored()!.exercises.flatMap((e) => e.done)).toEqual([]);
    later();
    await user.click(button('Serie hecha'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('puts the RIR on the set it names, though another has been noted meanwhile', async () => {
    const { user } = await setup({ exercises: [pressNoted()] });
    await openMore(user);
    keptElsewhere(workoutWith(2));
    await user.click(within(sheet().getByRole('group', { name: /RIR/ })).getByRole('button', { name: '2' }));
    expect(done().map((s) => s.rir)).toEqual([2, null]);
  });

  it('puts no RIR anywhere when the set it names is gone', async () => {
    const { user } = await setup({ exercises: [planned('we-press', 'press', { done: [set('s1', 100, 'lb', 10), set('s2', 100, 'lb', 9)] })] });
    await openMore(user);
    keptElsewhere(workoutWith(1));
    await user.click(within(sheet().getByRole('group', { name: /RIR/ })).getByRole('button', { name: '2' }));
    expect(done().map((s) => s.rir)).toEqual([null]);
  });

  /** The workout of `workoutWith`, with so many exercises of these. */
  const withExercises = (...ids: string[]) => {
    const w = workoutWith(0);
    const added = ids.map((exerciseId, i) => ({ ...w.exercises[0]!, id: `we-other-${i}`, exerciseId }));
    return { ...w, exercises: [...w.exercises, ...added] };
  };

  it('does not add a 31st that another copy made it', async () => {
    const { user } = await setup({}, library());
    await openMore(user);
    await press(user, 'Añadir ejercicio');
    keptElsewhere(withExercises(...Array.from({ length: 29 }, () => 'curl')));
    await press(user, /Remo con barra/);
    expect(stored()!.exercises).toHaveLength(30);
    expect(sheet().getByRole('alert')).toHaveTextContent('Un entreno admite hasta 30 ejercicios.');
  });

  it.each(['Añadir ejercicio', 'Cambiar ejercicio'])('does not repeat one added meanwhile, with "%s"', async (name) => {
    const { user } = await setup({}, library());
    await openMore(user);
    await press(user, name);
    keptElsewhere(withExercises('row'));
    await press(user, /Remo con barra/);
    expect(stored()!.exercises.map((e) => e.exerciseId)).toEqual(['press', 'row']);
  });

  it('shows no discs where there is no weight to go by', async () => {
    const skipped = planned('we-press', 'press', { skipped: true });
    const { user } = await setup({ exercises: [skipped] });
    await openMore(user);
    expect(sheet().queryByText(/disco|barra/i)).not.toBeInTheDocument();
  });

  it('says many of the same disc once, and draws a few', async () => {
    const rest = library({ history: false });
    Object.assign(rest.tables.ent_settings[0]!, { plates_lb: [2.5] });
    const { user } = await setup({}, rest);
    await type(user, weight(), '1045');
    await openMore(user);
    expect(sheet().getByText('200 × 2.5 lb por lado, barra de 45')).toBeInTheDocument();
    expect(screen.getByRole('dialog').querySelectorAll('.drawing i').length).toBeLessThanOrEqual(10);
  });

  it('says there are no discs when none are in Ajustes', async () => {
    const rest = library({ history: false });
    Object.assign(rest.tables.ent_settings[0]!, { plates_lb: [] });
    const { user } = await setup({}, rest);
    await type(user, weight(), '100');
    await openMore(user);
    expect(sheet().getByText('No tienes discos en Ajustes.')).toBeInTheDocument();
  });

  it('ends the rest on skipping the last one left', async () => {
    const curl = planned('we-curl', 'curl', { sets: 1, done: [set('s3', 20, 'lb', 8)] });
    const { user } = await setup({ exercises: [PRESS(), curl] });
    await tap(user);
    expect(restSaved()).not.toBeNull();
    await openMore(user);
    await press(user, 'Saltar hoy');
    expect(restSaved()).toBeNull();
  });

  it('announces the limit again on another tap', async () => {
    const many = Array.from({ length: 30 }, (_, i) => planned(`we-${i}`, 'press'));
    const { user } = await setup({}, library({ exercises: many }));
    await openMore(user);
    await press(user, 'Añadir ejercicio');
    const first = sheet().getByRole('alert');
    await press(user, 'Añadir ejercicio');
    expect(sheet().getByRole('alert')).not.toBe(first);
  });
});

describe('coming in with sets done', () => {
  it('brings the editor into view', async () => {
    const seen = vi.fn();
    Element.prototype.scrollIntoView = seen;
    await setup({ exercises: [pressNoted()] });
    expect(seen).toHaveBeenLastCalledWith({ block: 'nearest' });
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });
});

describe('a note being typed when the workout closes elsewhere', () => {
  it('says it was not saved', async () => {
    const { user } = await setup();
    await openMore(user);
    await user.type(noteField(), 'Banco tres');
    finishElsewhere(true);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se guardó');
    expect(window.location.pathname).toBe('/entrenar');
    expect(screen.getByRole('link', { name: 'Volver a Hoy' })).toBeInTheDocument();
  });

  it('goes to Hoy as before when there was nothing to save', async () => {
    const { user } = await setup();
    await openMore(user);
    finishElsewhere(true);
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(await screen.findByText('El entreno se terminó o siguió en otro dispositivo.')).toBeInTheDocument();
  });
});

it('leaves the unsent note available to copy after a remote finish',async()=>{
  const {user}=await setup();
  await openMore(user);
  await user.type(noteField(),'Anotación pendiente');
  finishElsewhere(true);
  expect(await screen.findByText('Anotación pendiente')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('No se guardó');
});
