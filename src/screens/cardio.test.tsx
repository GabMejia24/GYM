import { act, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { deviceId, deviceStore } from '@/offline/deviceStore';
import { createOutbox, type Kept } from '@/offline/outbox';
import { emptyDevice, refuseToSave } from '@/offline/testData';
import { createFakeAuth, session, sessionFor } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';
import { setOnline } from '@/test/phone';
import type { Cardio } from '@/training/types';

const config = { ok: true, url: 'https://example.supabase.co', key: 'test-key' } as const;
const STOPWATCH = 'entreno:cardio:user-a';

type Seed = NonNullable<Parameters<typeof createFakeRest>[0]>;

const data = (): Seed => ({
  ent_settings: [{ unit: 'lb', rest_seconds: 90 }],
  ent_exercises: [exerciseRow('press', 'Press de banca')],
  ent_sessions: [{ id: 'push', name: 'Empuje', optional: false, archived_at: null }],
  ent_session_items: [
    { id: '1', session_id: 'push', exercise_id: 'press', position: 1, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: null },
  ],
  ent_week: [{ weekday: 1, session_id: 'push' }],
});

/** Local time, in January 2027: the 11th is a Monday. */
const at = (day: number, hours = 12, minutes = 0, seconds = 0) =>
  vi.setSystemTime(new Date(2027, 0, day, hours, minutes, seconds));
const comeBack = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));
/** Past the time in which a second tap counts as the same one. */
let stamp = 0;
function tap(element: HTMLElement) {
  const event = createEvent.click(element);
  Object.defineProperty(event, 'timeStamp', { value: (stamp += 1000) });
  fireEvent(element, event);
}
/** Two taps at once, on whatever is there by then. */
function doubleTap(first: () => HTMLElement, second = first) {
  stamp += 1000;
  for (const [i, find] of [first, second].entries()) {
    const element = find();
    const event = createEvent.click(element);
    Object.defineProperty(event, 'timeStamp', { value: stamp + i * 50 });
    fireEvent(element, event);
  }
}

async function setup(path = '/cardio', rest = createFakeRest(data()), account = session) {
  window.history.replaceState(null, '', path);
  const view = render(<App config={config} client={{ ...createFakeAuth(account).client, ...rest.client }} />);
  await screen.findByRole('navigation');
  await screen.findByRole('heading', { level: 1 });
  return { rest, user: userEvent.setup(), view };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const noButton = (name: string | RegExp) => screen.queryByRole('button', { name });
const sheet = () => within(screen.getByRole('dialog'));
const clock = () => screen.getByRole('timer', { name: 'Tiempo de cardio' });
const recent = () => within(screen.getByRole('list', { name: 'Últimos' }));
const rows = () =>
  screen.queryByRole('list', { name: 'Últimos' })
    ? recent().queryAllByRole('listitem').map((row) => row.textContent)
    : [];
const saved = (rest: ReturnType<typeof createFakeRest>) => rest.tables.ent_cardio;
const stepsSaved = (rest: ReturnType<typeof createFakeRest>) =>
  rest.tables.ent_steps.map(({ date, steps }) => [date, steps]);
const type = (label: string, value: string) => fireEvent.change(sheet().getByLabelText(label), { target: { value } });
const later = async (...time: Parameters<typeof at>) => {
  at(...time);
  await comeBack();
};

beforeEach(() => {
  emptyDevice();
  window.history.replaceState(null, '', '/');
  vi.useFakeTimers({ toFake: ['Date'] });
  at(11);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const said = () => screen.getByRole('status');
const NOT_KEPT = /No se pudo guardar en este teléfono/;
/** True when the browser would ask before leaving. */
const leaving = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
/** What another tab of the app does: it writes, and this one is told. */
const elsewhere = (value: string | null) =>
  act(async () => {
    if (value === null) localStorage.removeItem(STOPWATCH);
    else localStorage.setItem(STOPWATCH, value);
    window.dispatchEvent(new StorageEvent('storage', { key: STOPWATCH, newValue: value }));
  });
const entries = (count: number): Record<string, unknown>[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `c${i}`,
    op: `op-${i}`,
    activity: 'walk',
    date: '2027-01-10',
    started_at: new Date(2027, 0, 10, 8, i).toISOString(),
    seconds: 600,
    manual: true,
    deleted: false,
  }));

describe('the cardio tab', () => {
  it('sits between Hoy and Rutina', async () => {
    await setup('/');
    const nav = within(screen.getByRole('navigation'));
    expect(nav.getAllByRole('link').map((link) => link.textContent)).toEqual(['Hoy', 'Cardio', 'Rutina', 'Progreso']);
    await userEvent.setup().click(nav.getByRole('link', { name: 'Cardio' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Cardio');
    expect(nav.getByRole('link', { name: 'Cardio' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('the stopwatch', () => {
  it('goes on by the real clock, closed and reopened', async () => {
    const { rest, view } = await setup();
    tap(button('Correr'));
    tap(button('Empezar'));
    expect(clock()).toHaveTextContent('0:00');
    view.unmount();
    at(11, 12, 7, 30);
    await setup('/cardio', rest);
    expect(clock()).toHaveTextContent('7:30');
    expect(button('Correr')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Caminar')).toBeDisabled();
  });

  it('does not count paused time, closed or not', async () => {
    const { rest, view } = await setup();
    tap(button('Empezar'));
    at(11, 12, 5);
    tap(button('Pausar'));
    expect(screen.getByText('En pausa')).toBeInTheDocument();
    view.unmount();
    at(11, 12, 30);
    await setup('/cardio', rest);
    expect(clock()).toHaveTextContent('5:00');
    tap(button('Seguir'));
    await later(11, 12, 32);
    expect(clock()).toHaveTextContent('7:00');
    tap(button('Terminar'));
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
    expect(saved(rest)[0]).toMatchObject({
      activity: 'walk',
      date: '2027-01-11',
      seconds: 420,
      manual: false,
      deleted: false,
      started_at: new Date(2027, 0, 11, 12).toISOString(),
    });
    expect(rows()).toEqual(['CaminarHoy7 min']);
    expect(screen.getByRole('status')).toHaveTextContent('Cardio guardado: Caminar, 7 min.');
    expect(button('Empezar')).toBeInTheDocument();
  });

  it('keeps one entry from a double tap on start or finish', async () => {
    const { rest } = await setup();
    doubleTap(
      () => button('Empezar'),
      () => button('Pausar'),
    );
    expect(button('Pausar')).toBeInTheDocument();
    await later(11, 12, 10);
    doubleTap(
      () => button('Terminar'),
      () => button('Anotar minutos a mano'),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
    expect(rows()).toHaveLength(1);
  });

  it('asks whether to discard one of less than 10 seconds', async () => {
    const { rest } = await setup();
    tap(button('Empezar'));
    at(11, 12, 0, 9);
    tap(button('Terminar'));
    expect(sheet().getByText('Duró menos de 10 segundos, así que no se guarda.')).toBeInTheDocument();
    tap(sheet().getByRole('button', { name: 'Cerrar' }));
    expect(button('Pausar')).toBeInTheDocument();
    tap(button('Terminar'));
    tap(sheet().getByRole('button', { name: 'Descartar' }));
    expect(button('Empezar')).toBeInTheDocument();
    expect(saved(rest)).toEqual([]);
    expect(rows()).toEqual([]);
  });

  it('closes that question by itself once it is no longer short', async () => {
    await setup();
    tap(button('Empezar'));
    at(11, 12, 0, 5);
    tap(button('Terminar'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await later(11, 12, 40);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(clock()).toHaveTextContent('40:00');
  });

  it('does not discard one that is no longer short when the tap comes late', async () => {
    await setup();
    tap(button('Empezar'));
    at(11, 12, 0, 5);
    tap(button('Terminar'));
    // Nothing has rendered since.
    at(11, 12, 40);
    tap(sheet().getByRole('button', { name: 'Descartar' }));
    expect(button('Pausar')).toBeInTheDocument();
    expect(deviceStore.get(STOPWATCH)).not.toBeNull();
  });

  it('does not discard a stopwatch another tab started since', async () => {
    await setup();
    tap(button('Empezar'));
    tap(button('Terminar'));
    const other = JSON.stringify({ id: 'other', activity: 'run', stretches: [{ from: Date.now(), to: null }] });
    await elsewhere(other);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(deviceStore.get(STOPWATCH)).toBe(other);
  });

  it('keeps the stopwatch, paused, while the entry cannot be stored', async () => {
    const { rest } = await setup();
    await setOnline(rest, false);
    tap(button('Empezar'));
    at(11, 12, 40);
    const full = refuseToSave();
    tap(button('Terminar'));
    expect(screen.getByText(NOT_KEPT)).toHaveAttribute('role', 'alert');
    expect(said()).toHaveTextContent('');
    expect(screen.getByText('En pausa')).toBeInTheDocument();
    await later(11, 12, 50);
    expect(clock()).toHaveTextContent('40:00');
    full.mockRestore();
    tap(button('Terminar'));
    expect(button('Empezar')).toBeInTheDocument();
    expect(screen.queryByText(NOT_KEPT)).not.toBeInTheDocument();
    expect(rows()).toEqual(['CaminarHoy40 min']);
    await setOnline(rest, true);
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
    expect(saved(rest)[0]).toMatchObject({ seconds: 2400 });
  });

  it('keeps it too when "Guardar N min" cannot be stored', async () => {
    const { rest } = await setup();
    await setOnline(rest, false);
    tap(button('Empezar'));
    await later(11, 17, 0);
    tap(button('Terminar'));
    refuseToSave();
    tap(sheet().getByRole('button', { name: 'Guardar 300 min' }));
    expect(screen.getByText(NOT_KEPT)).toBeInTheDocument();
    expect(button('Seguir')).toBeInTheDocument();
    expect(clock()).toHaveTextContent('5:00:00');
  });

  it('asks before leaving while the stopwatch is only in memory', async () => {
    await setup();
    expect(leaving()).toBe(false);
    refuseToSave();
    tap(button('Empezar'));
    expect(leaving()).toBe(true);
  });

  it('ticks only while it runs', async () => {
    const set = vi.spyOn(window, 'setInterval');
    const clear = vi.spyOn(window, 'clearInterval');
    const ticking = () => set.mock.results.filter((_, i) => set.mock.calls[i]![1] === 250).map((r) => r.value);
    await setup();
    expect(ticking()).toEqual([]);
    tap(button('Empezar'));
    expect(ticking()).toHaveLength(1);
    tap(button('Pausar'));
    expect(clear).toHaveBeenCalledWith(ticking()[0]);
    expect(ticking()).toHaveLength(1);
  });

  it('follows what another tab does with it, and saves nothing already ended there', async () => {
    const { rest } = await setup();
    const from = Date.now();
    tap(button('Empezar'));
    await later(11, 12, 30);
    await elsewhere(JSON.stringify({ id: 'x', activity: 'run', stretches: [{ from, to: from + 60_000 }] }));
    expect(clock()).toHaveTextContent('1:00');
    expect(button('Seguir')).toBeInTheDocument();
    // Ended there, and this tab not yet told.
    localStorage.removeItem(STOPWATCH);
    tap(button('Terminar'));
    expect(saved(rest)).toEqual([]);
    expect(rows()).toEqual([]);
    expect(button('Empezar')).toBeInTheDocument();
  });

  it('is of one account only', async () => {
    const { rest, view } = await setup();
    tap(button('Empezar'));
    const kept = deviceStore.get(STOPWATCH);
    view.unmount();
    await setup('/cardio', rest, sessionFor('user-b'));
    expect(button('Empezar')).toBeInTheDocument();
    tap(button('Empezar'));
    at(11, 12, 20);
    tap(button('Terminar'));
    expect(deviceStore.get(STOPWATCH)).toBe(kept);
  });

  it('counts real time across a change to summer time', async () => {
    vi.stubEnv('TZ', 'America/New_York');
    // 1:50, ten minutes before the clocks go from 2:00 to 3:00.
    vi.setSystemTime(new Date('2027-03-14T06:50:00Z'));
    expect(new Date().getHours()).toBe(1);
    const { rest } = await setup();
    tap(button('Empezar'));
    vi.setSystemTime(new Date('2027-03-14T07:10:00Z'));
    await comeBack();
    expect(new Date().getHours()).toBe(3);
    expect(clock()).toHaveTextContent('20:00');
    tap(button('Terminar'));
    await vi.waitFor(() => expect(saved(rest)[0]).toMatchObject({ seconds: 1200, date: '2027-03-14' }));
  });

  it('counts for the day it started, past midnight', async () => {
    at(11, 23, 50);
    const { rest } = await setup();
    tap(button('Empezar'));
    await later(12, 0, 20);
    tap(button('Terminar'));
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
    expect(saved(rest)[0]).toMatchObject({ date: '2027-01-11', seconds: 1800 });
    expect(rows()).toEqual(['CaminarAyer30 min']);
  });

  it('counts for the day it started even after a change of time zone', async () => {
    vi.stubEnv('TZ', 'America/Santo_Domingo');
    vi.setSystemTime(new Date('2027-01-12T03:45:00Z'));
    expect(new Date().getDate()).toBe(11);
    const { rest } = await setup();
    tap(button('Empezar'));
    // One hour east, where it was already the 12th when this started.
    vi.stubEnv('TZ', 'America/Sao_Paulo');
    vi.setSystemTime(new Date('2027-01-12T04:15:00Z'));
    tap(button('Terminar'));
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
    expect(saved(rest)[0]).toMatchObject({ date: '2027-01-11', seconds: 1800 });
  });

  it('takes the day from the start of one kept without it', async () => {
    at(11, 23, 50);
    deviceStore.set(STOPWATCH, JSON.stringify({ id: 'old', activity: 'walk', stretches: [{ from: Date.now(), to: null }] }));
    const { rest } = await setup();
    await later(12, 0, 20);
    tap(button('Terminar'));
    await vi.waitFor(() => expect(saved(rest)[0]).toMatchObject({ date: '2027-01-11' }));
  });

  it('never goes negative when the clock is set back', async () => {
    await setup();
    tap(button('Empezar'));
    await later(11, 11, 0);
    expect(clock()).toHaveTextContent('0:00');
    tap(button('Pausar'));
    expect(clock()).toHaveTextContent('0:00');
    tap(button('Seguir'));
    await later(11, 11, 1);
    expect(clock()).toHaveTextContent('1:00');
  });

  it('asks about one left running for hours, and can save it as it is', async () => {
    const { rest } = await setup();
    tap(button('Empezar'));
    await later(11, 17, 0);
    expect(clock()).toHaveTextContent('5:00:00');
    tap(button('Terminar'));
    expect(sheet().getByText(/lleva 5 h 0 min/)).toBeInTheDocument();
    expect(saved(rest)).toEqual([]);
    // What the button says, however long the sheet stays open.
    await later(11, 17, 30);
    tap(sheet().getByRole('button', { name: 'Guardar 300 min' }));
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
    expect(saved(rest)[0]).toMatchObject({ seconds: 18000 });
  });

  it('takes the right minutes for one left running overnight, on the day it started', async () => {
    at(11, 20, 0);
    const { rest, user } = await setup();
    tap(button('Correr'));
    tap(button('Empezar'));
    await later(13, 8, 0);
    tap(button('Terminar'));
    expect(sheet().queryByRole('button', { name: /^Guardar/ })).not.toBeInTheDocument();
    tap(sheet().getByRole('button', { name: 'Anotar los minutos a mano' }));
    expect(sheet().getByRole('button', { name: 'Correr' })).toHaveAttribute('aria-pressed', 'true');
    expect(sheet().getByLabelText('Fecha')).toHaveValue('2027-01-11');
    type('Minutos', '35');
    await user.click(sheet().getByRole('button', { name: 'Guardar cardio' }));
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
    expect(saved(rest)[0]).toMatchObject({ activity: 'run', date: '2027-01-11', seconds: 2100, manual: true });
    expect(button('Empezar')).toBeInTheDocument();
    expect(deviceStore.get(STOPWATCH)).toBeNull();
  });

  it('says when the phone is not keeping it', async () => {
    await setup();
    refuseToSave();
    tap(button('Empezar'));
    expect(screen.getByRole('alert')).toHaveTextContent('Este teléfono no está guardando lo que anotas.');
    expect(button('Pausar')).toBeInTheDocument();
  });

  it('starts from nothing when what is kept is damaged', async () => {
    deviceStore.set(STOPWATCH, '{"id":"x","activity":"swim","stretches":[]}');
    await setup();
    expect(button('Empezar')).toBeInTheDocument();
  });

  it('works without a connection and sends once', async () => {
    const { rest } = await setup();
    await setOnline(rest, false);
    tap(button('Empezar'));
    at(11, 12, 20);
    tap(button('Terminar'));
    expect(rows()).toEqual(['CaminarHoy20 min']);
    expect(saved(rest)).toEqual([]);
    await setOnline(rest, true);
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
  });
});

describe('minutes by hand', () => {
  async function open() {
    tap(button('Anotar minutos a mano'));
    expect(sheet().getByRole('heading', { level: 2 })).toHaveTextContent('Anotar cardio');
  }

  it.each(['', '0', '1441', '12,5', 'abc', '-3'])('refuses "%s" minutes and says why', async (minutes) => {
    const { rest, user } = await setup();
    await open();
    type('Minutos', minutes);
    await user.click(sheet().getByRole('button', { name: 'Guardar cardio' }));
    expect(sheet().getByRole('alert')).toHaveTextContent('Escribe los minutos, de 1 a 1,440.');
    expect(sheet().getByLabelText('Minutos')).toHaveFocus();
    expect(saved(rest)).toEqual([]);
  });

  it.each(['', '2027-01-12'])('refuses the date "%s"', async (date) => {
    const { rest, user } = await setup();
    await open();
    type('Minutos', '30');
    type('Fecha', date);
    await user.click(sheet().getByRole('button', { name: 'Guardar cardio' }));
    expect(sheet().getByRole('alert')).toHaveTextContent('Elige una fecha de hoy o anterior.');
    expect(saved(rest)).toEqual([]);
  });

  it.each([
    ['1', 60],
    ['1440', 86400],
  ])('saves %s minutes, today unless another day is picked', async (minutes, seconds) => {
    const { rest } = await setup();
    await open();
    expect(sheet().getByLabelText('Fecha')).toHaveValue('2027-01-11');
    expect(sheet().getByLabelText('Fecha')).toHaveAttribute('max', '2027-01-11');
    tap(sheet().getByRole('button', { name: 'Bicicleta' }));
    type('Minutos', minutes);
    const save = sheet().getByRole('button', { name: 'Guardar cardio' });
    doubleTap(() => save);
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
    expect(saved(rest)[0]).toMatchObject({ activity: 'bike', date: '2027-01-11', seconds, manual: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lists a past day after today, and lets it be corrected and deleted', async () => {
    const { rest, user } = await setup();
    await open();
    type('Minutos', '40');
    type('Fecha', '2027-01-07');
    await user.click(sheet().getByRole('button', { name: 'Guardar cardio' }));
    await open();
    type('Minutos', '25');
    await user.click(sheet().getByRole('button', { name: 'Guardar cardio' }));
    expect(rows()).toEqual(['CaminarHoy25 min', 'CaminarJueves, 7 de enero40 min']);

    await user.click(recent().getByRole('button', { name: /7 de enero/ }));
    expect(sheet().getByRole('heading', { level: 2 })).toHaveTextContent('Corregir cardio');
    expect(sheet().getByLabelText('Minutos')).toHaveValue('40');
    expect(sheet().getByLabelText('Fecha')).toHaveValue('2027-01-07');
    tap(sheet().getByRole('button', { name: 'Escaladora' }));
    type('Minutos', '45');
    await user.click(sheet().getByRole('button', { name: 'Guardar cambios' }));
    expect(rows()).toEqual(['CaminarHoy25 min', 'EscaladoraJueves, 7 de enero45 min']);
    await vi.waitFor(() =>
      expect(saved(rest).map((c) => c.seconds).sort()).toEqual([1500, 2700]),
    );

    await user.click(recent().getByRole('button', { name: /7 de enero/ }));
    await user.click(sheet().getByRole('button', { name: 'Borrar' }));
    const confirm = () => within(screen.getByRole('dialog', { name: 'Borrar cardio' }));
    expect(confirm().getByText('Se borra Escaladora, 45 min, del jueves, 7 de enero.')).toBeInTheDocument();
    expect(rows()).toHaveLength(2);
    await user.click(confirm().getByRole('button', { name: 'Borrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rows()).toEqual(['CaminarHoy25 min']);
    await vi.waitFor(() => expect(saved(rest).filter((c) => c.deleted)).toHaveLength(1));
  });

  it('keeps the exact time of a stopwatch entry when the minutes are not changed', async () => {
    const { rest, user } = await setup();
    tap(button('Empezar'));
    at(11, 12, 12, 34);
    tap(button('Terminar'));
    await user.click(recent().getByRole('button', { name: /13 min/ }));
    tap(sheet().getByRole('button', { name: 'Elíptica' }));
    await user.click(sheet().getByRole('button', { name: 'Guardar cambios' }));
    await vi.waitFor(() => expect(saved(rest)[0]).toMatchObject({ activity: 'elliptical', seconds: 754, manual: false }));
  });
});

describe('what is said, and what cannot be kept', () => {
  async function byHand(minutes: string) {
    tap(button('Anotar minutos a mano'));
    type('Minutos', minutes);
    tap(sheet().getByRole('button', { name: 'Guardar cardio' }));
  }

  it('says what was saved by hand, corrected and deleted', async () => {
    const { user } = await setup();
    await byHand('30');
    expect(said()).toHaveTextContent('Cardio guardado: Caminar, 30 min.');
    await user.click(recent().getByRole('button', { name: /30 min/ }));
    expect(said()).toHaveTextContent('');
    type('Minutos', '35');
    await user.click(sheet().getByRole('button', { name: 'Guardar cambios' }));
    expect(said()).toHaveTextContent('Cambios guardados: Caminar, 35 min.');
    await user.click(recent().getByRole('button', { name: /35 min/ }));
    await user.click(sheet().getByRole('button', { name: 'Borrar' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Borrar cardio' })).getByRole('button', { name: 'Borrar' }));
    expect(said()).toHaveTextContent('Cardio borrado: Caminar, 35 min.');
  });

  it('keeps the sheet while minutes by hand cannot be stored', async () => {
    const { rest } = await setup();
    await setOnline(rest, false);
    const full = refuseToSave();
    await byHand('30');
    expect(sheet().getByText(NOT_KEPT)).toHaveAttribute('role', 'alert');
    expect(said()).toHaveTextContent('');
    full.mockRestore();
    tap(sheet().getByRole('button', { name: 'Guardar cardio' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rows()).toEqual(['CaminarHoy30 min']);
  });

  it('keeps the stopwatch while the minutes that replace it cannot be stored', async () => {
    const { rest } = await setup();
    await setOnline(rest, false);
    tap(button('Empezar'));
    await later(11, 17, 0);
    tap(button('Terminar'));
    tap(sheet().getByRole('button', { name: 'Anotar los minutos a mano' }));
    type('Minutos', '30');
    refuseToSave();
    tap(sheet().getByRole('button', { name: 'Guardar cardio' }));
    expect(sheet().getByText(NOT_KEPT)).toBeInTheDocument();
    expect(deviceStore.get(STOPWATCH)).not.toBeNull();
  });
});

describe('an entry the phone did not store is not sent', () => {
  /** Time for anything queued to reach the server. */
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
  const sends = (rest: ReturnType<typeof createFakeRest>) => rest.names().filter((n) => n === 'ent_save_cardio');

  async function failedFinish() {
    const app = await setup();
    tap(button('Empezar'));
    at(11, 12, 40);
    const full = refuseToSave();
    tap(button('Terminar'));
    await settle();
    expect(sends(app.rest)).toEqual([]);
    expect(rows()).toEqual([]);
    full.mockRestore();
    return app;
  }

  it('so that going on with the stopwatch saves only its final time', async () => {
    const { rest } = await failedFinish();
    await later(12, 9, 0);
    tap(button('Seguir'));
    await later(12, 9, 10);
    tap(button('Terminar'));
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
    expect(saved(rest)[0]).toMatchObject({ seconds: 3000, date: '2027-01-11' });
    expect(sends(rest)).toHaveLength(1);
  });

  it('nor when the app is opened again', async () => {
    const { rest, view } = await failedFinish();
    view.unmount();
    await setup('/cardio', rest);
    await settle();
    expect(sends(rest)).toEqual([]);
    expect(rows()).toEqual([]);
    expect(button('Seguir')).toBeInTheDocument();
  });

  it('and one discarded after that stays unsaved', async () => {
    const { rest } = await setup();
    tap(button('Empezar'));
    await later(11, 17, 0);
    tap(button('Terminar'));
    const full = refuseToSave();
    tap(sheet().getByRole('button', { name: 'Guardar 300 min' }));
    full.mockRestore();
    tap(button('Terminar'));
    tap(sheet().getByRole('button', { name: 'Descartar' }));
    await settle();
    expect(button('Empezar')).toBeInTheDocument();
    expect(sends(rest)).toEqual([]);
    expect(rows()).toEqual([]);
  });

  it('by hand, closing the sheet leaves nothing noted', async () => {
    const { rest } = await setup();
    tap(button('Anotar minutos a mano'));
    type('Minutos', '30');
    const full = refuseToSave();
    tap(sheet().getByRole('button', { name: 'Guardar cardio' }));
    expect(sheet().getByRole('alert')).toHaveTextContent('no se anotó nada');
    full.mockRestore();
    tap(sheet().getByRole('button', { name: 'Cerrar' }));
    await settle();
    expect(sends(rest)).toEqual([]);
    expect(rows()).toEqual([]);
    expect(leaving()).toBe(false);
  });

  async function withOne() {
    const rest = createFakeRest({ ...data(), ent_cardio: entries(1) });
    const app = await setup('/cardio', rest);
    tap(await screen.findByRole('button', { name: /10 min/ }));
    return app;
  }

  it('a correction that fails leaves what there was', async () => {
    const { rest } = await withOne();
    type('Minutos', '45');
    const full = refuseToSave();
    tap(sheet().getByRole('button', { name: 'Guardar cambios' }));
    await settle();
    expect(rows()).toEqual(['CaminarAyer10 min']);
    expect(sends(rest)).toEqual([]);
    full.mockRestore();
    type('Minutos', '12');
    tap(sheet().getByRole('button', { name: 'Guardar cambios' }));
    await vi.waitFor(() => expect(sends(rest)).toHaveLength(1));
    expect(saved(rest)[0]).toMatchObject({ seconds: 720 });
    expect(rows()).toEqual(['CaminarAyer12 min']);
  });

  it('a delete that fails keeps the row', async () => {
    const { rest } = await withOne();
    refuseToSave();
    tap(sheet().getByRole('button', { name: 'Borrar' }));
    tap(within(screen.getByRole('dialog', { name: 'Borrar cardio' })).getByRole('button', { name: 'Borrar' }));
    await settle();
    expect(said()).toHaveTextContent('No se pudo borrar');
    expect(rows()).toEqual(['CaminarAyer10 min']);
    expect(sends(rest)).toEqual([]);
  });

  it('keeps an earlier change still waiting to be sent', async () => {
    const { rest } = await setup();
    await setOnline(rest, false);
    tap(button('Anotar minutos a mano'));
    type('Minutos', '10');
    tap(sheet().getByRole('button', { name: 'Guardar cardio' }));
    tap(recent().getByRole('button', { name: /10 min/ }));
    type('Minutos', '45');
    const full = refuseToSave();
    tap(sheet().getByRole('button', { name: 'Guardar cambios' }));
    expect(rows()).toEqual(['CaminarHoy10 min']);
    // What there was is still on the device, so nothing would be lost by leaving.
    expect(leaving()).toBe(false);
    full.mockRestore();
    await setOnline(rest, true);
    await vi.waitFor(() => expect(saved(rest)[0]).toMatchObject({ seconds: 600 }));
  });
});

describe('how far back', () => {
  const OLD = 'Elige una fecha de los últimos 59 días.';

  it('takes cardio from 58 days back, and no earlier', async () => {
    const { rest } = await setup();
    tap(button('Anotar minutos a mano'));
    expect(sheet().getByLabelText('Fecha')).toHaveAttribute('min', '2026-11-14');
    type('Minutos', '30');
    type('Fecha', '2026-11-13');
    tap(sheet().getByRole('button', { name: 'Guardar cardio' }));
    expect(sheet().getByRole('alert')).toHaveTextContent(OLD);
    type('Fecha', '2026-11-14');
    tap(sheet().getByRole('button', { name: 'Guardar cardio' }));
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
  });

  it('takes steps from 58 days back, and no earlier', async () => {
    const { rest } = await setup();
    tap(button('Anotar pasos'));
    expect(sheet().getByLabelText('Fecha')).toHaveAttribute('min', '2026-11-14');
    type('Pasos', '100');
    type('Fecha', '2026-11-13');
    tap(sheet().getByRole('button', { name: 'Guardar pasos' }));
    expect(sheet().getByRole('alert')).toHaveTextContent(OLD);
    type('Fecha', '2026-11-14');
    tap(sheet().getByRole('button', { name: 'Guardar pasos' }));
    await vi.waitFor(() => expect(stepsSaved(rest)).toEqual([['2026-11-14', 100]]));
  });

  it('still corrects an older entry that is listed', async () => {
    const rest = createFakeRest({ ...data(), ent_cardio: [{ ...entries(1)[0]!, date: '2026-10-01' }] });
    const { user } = await setup('/cardio', rest);
    await user.click(await screen.findByRole('button', { name: /10 min/ }));
    expect(sheet().getByLabelText('Fecha')).toHaveAttribute('min', '2026-10-01');
    type('Minutos', '12');
    await user.click(sheet().getByRole('button', { name: 'Guardar cambios' }));
    await vi.waitFor(() => expect(saved(rest)[0]).toMatchObject({ date: '2026-10-01', seconds: 720 }));
  });

  it.each([
    [19, 19, false],
    [21, 20, true],
  ])('of %s entries lists %s, and says so when there may be more', async (count, shown, told) => {
    await setup('/cardio', createFakeRest({ ...data(), ent_cardio: entries(count) }));
    await vi.waitFor(() => expect(rows()).toHaveLength(shown));
    expect(!!screen.queryByText('Se ven los 20 más recientes.')).toBe(told);
  });
});

describe('the styles of the steps card', () => {
  it('do not reach the title of its sheet', async () => {
    const fs = await vi.importActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('node:fs');
    const css = fs.readFileSync('src/styles/cardio.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const headings = [...css.matchAll(/([^{}]+)\{[^}]*\}/g)]
      .flatMap((rule) => rule[1]!.split(','))
      .map((selector) => selector.trim())
      .filter((selector) => selector.endsWith('h2'));
    await setup();
    const card = screen.getByRole('heading', { level: 2, name: 'Pasos de hoy' });
    tap(button('Anotar pasos'));
    const title = sheet().getByRole('heading', { level: 2 });
    expect(headings.some((selector) => card.matches(selector))).toBe(true);
    expect(headings.filter((selector) => title.matches(selector))).toEqual([]);
  });
});

describe('steps', () => {
  async function open(user: ReturnType<typeof userEvent.setup>) {
    await user.click(button(/^(Anotar|Corregir) pasos$/));
  }
  async function note(user: ReturnType<typeof userEvent.setup>, value: string) {
    await open(user);
    type('Pasos', value);
    await user.click(sheet().getByRole('button', { name: 'Guardar pasos' }));
  }

  it.each(['8500', '8,500', '8.500', ' 8 500 '])('takes "%s" for 8500', async (value) => {
    const { rest, user } = await setup();
    await note(user, value);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('8,500')).toBeInTheDocument();
    await vi.waitFor(() => expect(stepsSaved(rest)).toEqual([['2027-01-11', 8500]]));
  });

  it.each([
    ['', 'Escribe tus pasos.'],
    ['muchos', 'Escribe solo el número, como 8,500.'],
    ['8,5', 'Escribe solo el número, como 8,500.'],
    ['-10', 'Escribe solo el número, como 8,500.'],
    ['200001', 'Son demasiados: como mucho 200,000.'],
  ])('says what is wrong with "%s"', async (value, message) => {
    const { rest, user } = await setup();
    await note(user, value);
    expect(sheet().getByRole('alert')).toHaveTextContent(message);
    expect(sheet().getByLabelText('Pasos')).toHaveFocus();
    expect(stepsSaved(rest)).toEqual([]);
  });

  it('replaces the number of a day, and picks a past one but not a future one', async () => {
    const { rest, user } = await setup();
    await note(user, '4000');
    await open(user);
    expect(sheet().getByLabelText('Pasos')).toHaveValue('4000');
    expect(sheet().getByLabelText('Fecha')).toHaveAttribute('max', '2027-01-11');
    type('Pasos', '200000');
    await user.click(sheet().getByRole('button', { name: 'Guardar pasos' }));
    expect(screen.getByText('200,000')).toBeInTheDocument();

    await open(user);
    type('Fecha', '2027-01-12');
    await user.click(sheet().getByRole('button', { name: 'Guardar pasos' }));
    expect(sheet().getByRole('alert')).toHaveTextContent('Elige una fecha de hoy o anterior.');
    type('Fecha', '2027-01-09');
    expect(sheet().getByLabelText('Pasos')).toHaveValue('');
    type('Pasos', '0');
    await user.click(sheet().getByRole('button', { name: 'Guardar pasos' }));
    // Today's stays as it was.
    expect(screen.getByText('200,000')).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(stepsSaved(rest).sort()).toEqual([
        ['2027-01-09', 0],
        ['2027-01-11', 200000],
      ]),
    );

    await open(user);
    type('Fecha', '2027-01-09');
    expect(sheet().getByLabelText('Pasos')).toHaveValue('0');
  });

  it('keeps the number typed before the day is picked, and asks for the day first', async () => {
    const { rest, user } = await setup();
    await note(user, '4000');
    await open(user);
    const [first, second] = screen.getByRole('dialog').querySelectorAll('input');
    expect(first).toBe(sheet().getByLabelText('Fecha'));
    expect(second).toBe(sheet().getByLabelText('Pasos'));
    type('Pasos', '9000');
    type('Fecha', '2027-01-10');
    expect(sheet().getByLabelText('Pasos')).toHaveValue('9000');
    await user.click(sheet().getByRole('button', { name: 'Guardar pasos' }));
    await vi.waitFor(() =>
      expect(stepsSaved(rest).sort()).toEqual([
        ['2027-01-10', 9000],
        ['2027-01-11', 4000],
      ]),
    );
  });

  it('refills from the day picked while nothing is typed', async () => {
    const { user } = await setup();
    await note(user, '4000');
    await open(user);
    type('Fecha', '2027-01-10');
    expect(sheet().getByLabelText('Pasos')).toHaveValue('');
    type('Fecha', '2027-01-11');
    expect(sheet().getByLabelText('Pasos')).toHaveValue('4000');
  });

  it('shows the same number on Hoy and on Cardio, and starts again the next day', async () => {
    const { user } = await setup('/');
    await note(user, '6200');
    expect(screen.getByRole('heading', { level: 2, name: 'Pasos de hoy' })).toBeInTheDocument();
    expect(screen.getByText('6,200')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Cardio' }));
    expect(screen.getByText('6,200')).toBeInTheDocument();
    await later(12);
    expect(screen.queryByText('6,200')).not.toBeInTheDocument();
    expect(button('Anotar pasos')).toBeInTheDocument();
  });
});

describe('cardio while a workout is open', () => {
  it('neither blocks it nor changes it', async () => {
    const started = new Date(2027, 0, 11, 11, 0).toISOString();
    const rest = createFakeRest({
      ...data(),
      ent_workouts: [
        {
          id: 'w1',
          device: deviceId(),
          op: 'op-1',
          session_id: 'push',
          session_name: 'Empuje',
          date: '2027-01-11',
          started_at: started,
          finished_at: null,
          discarded: false,
          week_plan: ['push'],
          feeling: null,
          note: '',
          exercises: [],
        },
      ],
    });
    const { user } = await setup('/cardio', rest);
    const before = structuredClone(rest.tables.ent_workouts);
    tap(button('Empezar'));
    at(11, 12, 15);
    tap(button('Terminar'));
    await vi.waitFor(() => expect(saved(rest)).toHaveLength(1));
    expect(rest.tables.ent_workouts).toEqual(before);
    expect(rest.names()).not.toContain('ent_save_workout');
    await user.click(screen.getByRole('link', { name: 'Hoy' }));
    expect(screen.getByRole('link', { name: /Continuar|Terminar entreno/ })).toBeInTheDocument();
    expect(noButton('Empezar')).not.toBeInTheDocument();
  });
});

describe('the number to type', () => {
  it('has the focus on opening the steps, with what there was selected', async () => {
    await setup();
    tap(button('Anotar pasos'));
    expect(sheet().getByLabelText('Pasos')).toHaveFocus();
  });

  it('has the focus on noting minutes by hand', async () => {
    await setup();
    tap(button('Anotar minutos a mano'));
    expect(sheet().getByLabelText('Minutos')).toHaveFocus();
  });
});

describe('a correction goes over the entry as it is by then', () => {
  const onPhone = () => createOutbox('user-a', () => {}).get('cardio', 'c0') as Extract<Kept, { kind: 'cardio' }>;
  /** What another tab wrote on the phone, this screen not told yet. */
  function changedElsewhere(change: Partial<Cardio>) {
    const [row] = entries(1);
    const { started_at, op, ...entry } = row as Record<string, unknown>;
    const body = { ...entry, startedAt: started_at, ...change } as Cardio;
    createOutbox('user-a', () => {}).put({ kind: 'cardio', id: 'c0', body, base: op as string });
  }
  const GONE = 'Ese cardio ya se había borrado. No se guardó nada.';

  async function correcting() {
    const rest = createFakeRest({ ...data(), ent_cardio: entries(1) });
    const app = await setup('/cardio', rest);
    await setOnline(rest, false);
    tap(recent().getByRole('button'));
    return app;
  }
  const saveChanges = () => tap(sheet().getByRole('button', { name: 'Guardar cambios' }));

  it('writes nothing when nothing was changed', async () => {
    await correcting();
    changedElsewhere({ activity: 'bike', seconds: 2100 });
    const { op } = onPhone();
    saveChanges();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onPhone()).toMatchObject({ op, body: { activity: 'bike', seconds: 2100 } });
  });

  it('changes only what was changed here', async () => {
    await correcting();
    changedElsewhere({ seconds: 2100 });
    tap(sheet().getByRole('button', { name: 'Correr' }));
    saveChanges();
    expect(onPhone().body).toMatchObject({ activity: 'run', seconds: 2100, date: '2027-01-10' });
  });

  it('does not bring back one deleted meanwhile, and says so', async () => {
    await correcting();
    changedElsewhere({ deleted: true });
    type('Minutos', '30');
    saveChanges();
    expect(onPhone().body).toMatchObject({ deleted: true, seconds: 600 });
    expect(said()).toHaveTextContent(GONE);
  });

  it('says so too when the screen learns of the deletion with the sheet open', async () => {
    await correcting();
    await act(async () => {
      changedElsewhere({ deleted: true });
      window.dispatchEvent(new StorageEvent('storage', { key: 'entreno:out:user-a:cardio:c0', newValue: 'x' }));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(said()).toHaveTextContent(GONE);
  });

  it('by hand, for a stopwatch ended meanwhile, notes nothing and says so', async () => {
    const { rest } = await setup();
    await setOnline(rest, false);
    tap(button('Empezar'));
    await later(11, 17, 0);
    tap(button('Terminar'));
    tap(sheet().getByRole('button', { name: 'Anotar los minutos a mano' }));
    type('Minutos', '30');
    localStorage.removeItem(STOPWATCH);
    tap(sheet().getByRole('button', { name: 'Guardar cardio' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(createOutbox('user-a', () => {}).list()).toEqual([]);
    expect(said()).toHaveTextContent('Ese cronómetro ya se había terminado, así que no se anotó nada.');
  });
});

it('corrects an old step count above the version read, without deleting it',async()=>{
  const version=3000000000000;
  const rest=createFakeRest({...data(),ent_steps:[{date:'2020-01-01',steps:8000,version}]});
  await setup('/cardio/historial',rest);
  fireEvent.click(await screen.findByText('8,000 pasos'));
  type('Pasos','9000');
  fireEvent.click(sheet().getByText('Guardar pasos'));
  await vi.waitFor(()=>expect(rest.tables.ent_steps).toMatchObject([{steps:9000,version:version+1}]));
});

it('discards a paused short stopwatch only after confirmation',async()=>{
  await setup();
  tap(button('Empezar'));
  tap(button('Pausar'));
  tap(button('Descartar cronómetro'));
  expect(localStorage.getItem(STOPWATCH)).not.toBeNull();
  tap(sheet().getByText('Descartar'));
  expect(localStorage.getItem(STOPWATCH)).toBeNull();
});
