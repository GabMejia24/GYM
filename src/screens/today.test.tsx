import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { useToday } from '@/gym/useToday';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';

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

async function setup(seed = data()) {
  const rest = createFakeRest(seed);
  render(<App config={config} client={{ ...createFakeAuth(session).client, ...rest.client }} />);
  await screen.findByRole('navigation');
  return { rest, user: userEvent.setup() };
}

/** Local time, in January 2027: the 11th is a Monday. */
const at = (day: number, hours = 12, minutes = 0) => vi.setSystemTime(new Date(2027, 0, day, hours, minutes));
const comeBack = () => act(() => void document.dispatchEvent(new Event('visibilitychange')));
const week = () => within(screen.getByRole('list', { name: 'Tu semana' }));
const exercises = () => within(screen.getByRole('list', { name: 'Ejercicios de hoy' }));
const days = () => week().getAllByRole('img').map((day) => day.getAttribute('aria-label'));

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  vi.useFakeTimers({ toFake: ['Date'] });
  at(11);
});
afterEach(() => vi.useRealTimers());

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
    expect(screen.queryByRole('button', { name: /Empezar/ })).not.toBeInTheDocument();
  });

  it('lists each exercise with its sets and range', async () => {
    await setup();
    expect(exercises().getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'Press de banca3 series de 8 a 12',
      'Plancha3 series de 30 a 60 s · descanso 45 s',
      'Zancada2 series de 8 por lado · sin descanso',
      'Paseo del granjero3 series de 30 a 40 m',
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
