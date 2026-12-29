import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { deviceId } from '@/offline/deviceStore';
import { createOutbox } from '@/offline/outbox';
import { emptyDevice } from '@/offline/testData';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';
import type { Workout } from '@/training/types';

const config = { ok: true, url: 'https://example.supabase.co', key: 'test-key' } as const;

const set = (id: string) => ({
  id,
  weight: 100,
  unit: 'lb',
  reps: 10,
  rir: null,
  done_at: new Date(2027, 0, 11, 11, 30).toISOString(),
});

const planned = (id: string, done = 0, extra: Record<string, unknown> = {}) => ({
  id,
  exercise_id: 'press',
  measure: 'reps',
  per_side: false,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  skipped: false,
  checked_at: null,
  note: '',
  done: Array.from({ length: done }, (_, i) => set(`${id}-${i}`)),
  ...extra,
});

const ITEM = { id: '1', session_id: 'push', exercise_id: 'press', position: 1, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: null };

async function setup(exercises = [planned('a', 2)], extra: Record<string, Record<string, unknown>[]> = {}) {
  const rest = createFakeRest({
    ...extra,
    ent_settings: [{ unit: 'lb', rest_seconds: 90 }],
    ent_exercises: [exerciseRow('press', 'Press de banca')],
    ent_sessions: [{ id: 'push', name: 'Empuje', optional: false, archived_at: null }],
    ent_week: [{ weekday: 1, session_id: 'push' }],
    ent_workouts: [
      ...(extra.ent_workouts ?? []),
      {
        id: 'w1',
        device: deviceId(),
        op: 'op-1',
        session_id: 'push',
        session_name: 'Empuje',
        date: '2027-01-11',
        started_at: new Date(2027, 0, 11, 11, 0).toISOString(),
        finished_at: null,
        discarded: false,
        week_plan: ['push'],
        feeling: null,
        note: '',
        exercises,
      },
    ],
  });
  const view = render(<App config={config} client={{ ...createFakeAuth(session).client, ...rest.client }} />);
  await screen.findByRole('heading', { level: 1, name: 'Terminar entreno' });
  return { rest, view, user: userEvent.setup() };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const stored = () =>
  createOutbox('user-a', () => {}).list().find((doc) => doc.id === 'w1')?.body as Workout | undefined;
const stat = (name: string) => screen.getByText(name, { selector: 'dt' }).nextElementSibling;
const noteField = () => screen.getByRole('textbox', { name: 'Nota del entreno' });

beforeEach(() => {
  emptyDevice();
  window.history.replaceState(null, '', '/entrenar/terminar');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 11, 12, 0));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the end of a workout', () => {
  it('says how long it has been and how many sets were done', async () => {
    await setup([planned('a', 3), planned('b', 1, { skipped: true })]);
    expect(stat('Duración')).toHaveTextContent('1:00:00');
    // A skipped one counts for what was done of it, and misses nothing.
    expect(stat('Series')).toHaveTextContent('4');
    expect(screen.queryByText(/Falta/)).not.toBeInTheDocument();
  });

  it.each([
    [[planned('a', 2)], 'Falta 1 serie.'],
    [[planned('a', 1), planned('b'), planned('c', 0, { skipped: true })], 'Faltan 5 series.'],
  ])('says how many are missing when finishing early', async (exercises, text) => {
    await setup(exercises);
    expect(screen.getByText(text, { exact: false })).toBeInTheDocument();
    expect(button('Listo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Seguir entrenando' })).toHaveAttribute('href', '/entrenar');
  });

  it('takes a checked exercise as done', async () => {
    await setup([planned('a', 0, { checked_at: new Date(2027, 0, 11, 11, 10).toISOString() })]);
    expect(screen.queryByText(/Falta/)).not.toBeInTheDocument();
    expect(button('Listo')).toBeInTheDocument();
  });

  it('finishes with "Listo" at that moment and goes to Hoy', async () => {
    const { user, rest } = await setup();
    expect(stored()?.finishedAt ?? null).toBeNull();
    vi.setSystemTime(new Date(2027, 0, 11, 12, 5));
    await user.click(button('Listo'));
    expect(stored()).toMatchObject({ finishedAt: new Date(2027, 0, 11, 12, 5).toISOString(), feeling: null, note: '' });
    expect(window.location.pathname).toBe('/');
    await vi.waitFor(() => expect(rest.tables.ent_workouts[0]!.finished_at).not.toBeNull());
  });

  it('keeps how it felt, which can be taken off again', async () => {
    const { user } = await setup();
    const feeling = within(screen.getByRole('group', { name: /Cómo te sentiste/ }));
    expect(feeling.getAllByRole('button').map((b) => b.textContent)).toEqual(['Flojo', 'Bien', 'Fuerte']);
    await user.click(feeling.getByRole('button', { name: 'Fuerte' }));
    expect(stored()!.feeling).toBe('strong');
    await user.click(feeling.getByRole('button', { name: 'Fuerte' }));
    expect(stored()!.feeling).toBeNull();
    await user.click(feeling.getByRole('button', { name: 'Flojo' }));
    await user.click(button('Listo'));
    expect(stored()).toMatchObject({ feeling: 'low' });
    expect(stored()!.finishedAt).not.toBeNull();
  });

  it('keeps a note typed just before "Listo"', async () => {
    const { user, rest } = await setup();
    await user.type(noteField(), 'Buen día');
    await user.click(button('Listo'));
    expect(stored()).toMatchObject({ note: 'Buen día' });
    expect(stored()!.finishedAt).not.toBeNull();
    await vi.waitFor(() => expect(rest.tables.ent_workouts[0]!.note).toBe('Buen día'));
  });

  it('keeps a note typed just before going back to training', async () => {
    const { user } = await setup();
    await user.type(noteField(), 'Buen día');
    await user.click(screen.getByRole('link', { name: 'Seguir entrenando' }));
    expect(window.location.pathname).toBe('/entrenar');
    expect(stored()).toMatchObject({ note: 'Buen día', finishedAt: null });
  });

  it('offers only to discard one with no sets, and asks first', async () => {
    const { user } = await setup([planned('a')]);
    expect(screen.queryByRole('button', { name: 'Listo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(button('Descartar entreno'));
    expect(stored()?.discarded ?? false).toBe(false);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerrar' }));
    expect(stored()?.discarded ?? false).toBe(false);
    await user.click(button('Descartar entreno'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Descartar' }));
    expect(stored()!.discarded).toBe(true);
    expect(window.location.pathname).toBe('/');
  });
});

/** Another copy of the app leaves the workout so; `heard`, this one is told of it. */
function keptElsewhere(change: Partial<Workout>, heard = true) {
  const outbox = createOutbox('user-a', () => {});
  const body: Workout = {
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
    exercises: [],
    ...change,
  };
  outbox.put({ kind: 'workout', id: body.id, body, base: 'op-1' });
  const key = `entreno:out:user-a:${body.id}`;
  if (heard) act(() => void window.dispatchEvent(new StorageEvent('storage', { key, newValue: '1' })));
}

const finishedAt = new Date(2027, 0, 11, 11, 50).toISOString();
const notedPress: Workout['exercises'][number] = {
  id: 'a',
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
  done: [{ id: 'new', weight: 100, unit: 'lb', reps: 10, rir: null, doneAt: finishedAt }],
};

describe('the workout changing under the end screen', () => {
  it('says the note was not saved when it closes while being typed', async () => {
    const { user } = await setup();
    await user.type(noteField(), 'Buen día');
    keptElsewhere({ finishedAt });
    expect(screen.getByRole('alert')).toHaveTextContent('No se guardó');
    expect(screen.getByRole('link', { name: 'Volver a Hoy' })).toBeInTheDocument();
  });

  it('never puts that note on another open workout', async () => {
    const { user } = await setup();
    await user.type(noteField(), 'Buen día');
    keptElsewhere({ finishedAt }, false);
    keptElsewhere({ id: 'w2', startedAt: new Date(2027, 0, 11, 11, 55).toISOString() });
    expect(screen.getByRole('alert')).toHaveTextContent('No se guardó');
    const other = createOutbox('user-a', () => {}).list().find((doc) => doc.id === 'w2')!.body as Workout;
    expect(other.note).toBe('');
  });

  it('says on Hoy why it was left when it closes elsewhere with nothing typed', async () => {
    await setup();
    keptElsewhere({ finishedAt });
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(await screen.findByText('El entreno se terminó o siguió en otro dispositivo.')).toBeInTheDocument();
  });

  it('says nothing of the kind after "Listo"', async () => {
    const { user } = await setup();
    await user.click(button('Listo'));
    expect(screen.queryByText('El entreno se terminó o siguió en otro dispositivo.')).not.toBeInTheDocument();
  });

  it('closes the question when a set arrives while asking', async () => {
    await setup([planned('a')]);
    const user = userEvent.setup();
    await user.click(button('Descartar entreno'));
    keptElsewhere({ exercises: [notedPress] });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button('Listo')).toBeInTheDocument();
    expect(stored()).toMatchObject({ discarded: false, finishedAt: null });
  });

  it('neither discards nor finishes with a set this screen has not heard of', async () => {
    const { user } = await setup([planned('a')]);
    await user.click(button('Descartar entreno'));
    keptElsewhere({ exercises: [notedPress] }, false);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Descartar' }));
    expect(stored()).toMatchObject({ discarded: false, finishedAt: null });
    expect(window.location.pathname).toBe('/entrenar/terminar');
  });
});

describe('a double tap on "Listo"', () => {
  it('starts nothing on Hoy', async () => {
    const { user } = await setup([planned('a', 1)], { ent_session_items: [ITEM] });
    await user.click(button('Listo'));
    await user.click(await screen.findByRole('button', { name: 'Entrenar otra vez' }));
    expect(window.location.pathname).toBe('/');
    // The finished one may be gone by now, once sent and read back; no other may be there.
    expect(createOutbox('user-a', () => {}).list().filter((doc) => doc.id !== 'w1')).toEqual([]);
  });
});

it('announces improvements before saving, including skipped sets only once',async()=>{
  const prior={id:'prior',date:'2027-01-03',started_at:'2027-01-03T08:00Z',
    finished_at:'2027-01-03T08:30Z',discarded:false,exercises:[planned('prior',1)]};
  await setup([planned('a',0,{skipped:true,done:[{...set('a'),weight:120},{...set('b'),reps:12}]})],
    {ent_workouts:[prior]});
  expect(screen.getByText('Récords')).toBeVisible();
  expect(screen.getByText('Peso máximo · 120 lb')).toBeVisible();
  expect(screen.getByText('12 repeticiones con 100 lb')).toBeVisible();
  expect(screen.getByText('Máximo estimado · 160 lb')).toBeVisible();
  expect(stored()?.finishedAt ?? null).toBeNull();
});
it('does not turn a first visit into a record',async()=>{
  await setup();
  expect(screen.queryByText('Récords')).toBeNull();
});
