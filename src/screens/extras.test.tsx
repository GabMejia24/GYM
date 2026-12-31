import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';
import { setOnline } from '@/test/phone';
import { isDeload, weeksWithoutDeload } from '@/training/deload';
import { monday, offset, setsByMuscle } from '@/training/progress';
import { localDate } from '@/training/workout';
import type { Exercise } from '@/gym/types';

const today = localDate(new Date());

function workout(id: string, date: string, more: Record<string, unknown> = {}) {
  const at = `${date}T09:00:00.000Z`;
  return {
    id, device: 'other', op: `op-${id}`, session_id: 's', session_name: 'Empuje', date, started_at: at,
    finished_at: `${date}T09:30:00.000Z`, discarded: false, week_plan: ['s'], feeling: null, note: '',
    exercises: [{
      id: `slot-${id}`, exercise_id: 'x', measure: 'reps', sets: 3, reps_min: 5, reps_max: 8, rest_seconds: 90,
      per_side: false, skipped: false, note: '', checked_at: null,
      done: [1, 2, 3].map((n) => ({ id: `${id}-${n}`, weight: 40, unit: 'lb', reps: 8, rir: null, done_at: at })),
    }],
    ...more,
  };
}
/** One workout in each of the `count` weeks before this one. */
const weeksBefore = (count: number) =>
  Array.from({ length: count }, (_, i) => workout(`w${i}`, offset(monday(today), -7 * (i + 1))));

function open(path: string, seed: Parameters<typeof createFakeRest>[0] = {}) {
  const rest = createFakeRest({
    ent_settings: [{ unit: 'lb', rest_seconds: 90 }],
    ent_exercises: [exerciseRow('x', 'Remo')],
    ent_sessions: [{ id: 's', name: 'Empuje', optional: false, archived_at: null }],
    ent_session_items: [
      { id: 'i', session_id: 's', exercise_id: 'x', position: 1, sets: 3, reps_min: 5, reps_max: 8, rest_seconds: null },
    ],
    ent_week: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, session_id: 's' })),
    ...seed,
  });
  window.history.replaceState(null, '', path);
  const view = render(
    <App
      config={{ ok: true, url: 'https://example.supabase.co', key: 'test' }}
      client={{ ...createFakeAuth(session).client, ...rest.client }}
    />,
  );
  return { rest, ...view };
}

afterEach(() => vi.unstubAllGlobals());

describe('the deload week', () => {
  it('is counted from the last one, before this week, and a week off starts over', () => {
    const at = (n: number) => offset('2027-03-01', -7 * n);
    const weeks = (list: [number, boolean][]) => new Map(list.map(([n, deload]) => [at(n), deload]));
    expect(weeksWithoutDeload(weeks([[0, false], [1, false], [2, false], [3, true], [4, false]]), '2027-03-04')).toBe(2);
    expect(weeksWithoutDeload(weeks([[1, false], [3, false]]), '2027-03-01')).toBe(1);
    expect(weeksWithoutDeload(weeks([[0, false], [2, false]]), '2027-03-07')).toBe(0);
  });

  it('goes by the decision of its week, else by its workouts', () => {
    const trained = new Map([['2027-03-01', true]]);
    expect(isDeload({}, trained, '2027-03-07')).toBe(true);
    expect(isDeload({ week: '2027-03-01', on: false }, trained, '2027-03-07')).toBe(false);
    expect(isDeload({ week: '2027-03-01', on: true }, trained, '2027-03-08')).toBe(false);
  });

  it('is not proposed after five weeks', async () => {
    open('/', { ent_workouts: weeksBefore(5) });
    await screen.findByRole('button', { name: 'Empezar' });
    expect(screen.queryByText(/semanas seguidas/)).toBeNull();
  });

  it('is proposed after six, and halves the sets without raising the weight', async () => {
    const { rest } = open('/', { ent_workouts: weeksBefore(6) });
    expect(await screen.findByText(/Llevas 6 semanas seguidas/)).toBeVisible();
    expect(screen.queryByText('Te toca una semana de descarga')).toBeNull();
    // Every set got to the top last time, so an ordinary day goes up.
    expect(screen.getByText('42.5 lb')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Empezar descarga' }));
    expect(screen.getByText(/^2 series de 5 a 8/)).toBeVisible();
    expect(screen.getByText('40 lb')).toBeVisible();
    expect(screen.queryByText('Subes peso')).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: /Remo/ }));
    await waitFor(() => expect(rest.tables.ent_workouts).toHaveLength(7));
    const sent = rest.tables.ent_workouts.at(-1)!;
    expect(sent).toMatchObject({ deload: true, exercises: [{ sets: 2 }] });
    expect((sent.exercises as { done: unknown[] }[])[0]!.done).toMatchObject([{ weight: 40 }, { weight: 40 }]);
    expect(screen.getByText(/Descarga · Sin terminar/)).toBeVisible();
  });

  it('can be put off, and is said more clearly after eight', async () => {
    const { unmount } = open('/', { ent_workouts: weeksBefore(8) });
    expect(await screen.findByText('Te toca una semana de descarga')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Posponer una semana' }));
    expect(screen.queryByText(/semanas seguidas/)).toBeNull();
    unmount();
    open('/', { ent_workouts: weeksBefore(8) });
    await screen.findByRole('button', { name: 'Empezar' });
    expect(screen.queryByText(/semanas seguidas/)).toBeNull();
  });

  it('can be undone, and is no last time', async () => {
    const light = workout('light', monday(today), {
      deload: true,
      exercises: [{ ...workout('l', today).exercises[0]!, sets: 1, done: [{ id: 'd', weight: 10, unit: 'lb', reps: 5, rir: null, done_at: `${today}T09:00:00Z` }] }],
    });
    open('/', { ent_workouts: [...weeksBefore(1), light] });
    // On another phone it is known by its workouts.
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar descarga' }));
    expect(screen.queryByText('Semana de descarga')).toBeNull();
    if (monday(today) !== today) expect(screen.getByText('42.5 lb')).toBeVisible();
  });
});

describe('body weight', () => {
  const note = (value: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Anotar peso corporal' }));
    fireEvent.change(screen.getByLabelText('Peso (lb)'), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar peso' }));
  };

  it('is noted without a connection, corrected, and deleted', async () => {
    const { rest } = open('/progreso');
    await screen.findByText(/Anota tu peso cuando quieras/);
    await setOnline(rest, false);
    note('172,5');
    expect(await screen.findByText('172.5 lb')).toBeVisible();
    expect(screen.getByRole('img', { name: `Peso corporal por día. ${today}, 172.5 lb` })).toBeVisible();
    expect(rest.tables.ent_body_weight).toEqual([]);
    await setOnline(rest, true);
    await waitFor(() => expect(rest.tables.ent_body_weight).toMatchObject([{ date: today, weight: 172.5, unit: 'lb' }]));

    note('171');
    await waitFor(() => expect(rest.tables.ent_body_weight).toMatchObject([{ weight: 171 }]));
    fireEvent.click(screen.getByRole('button', { name: 'Anotar peso corporal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Borrar el peso de ese día' }));
    expect(await screen.findByText(/Anota tu peso cuando quieras/)).toBeVisible();
    await waitFor(() => expect(rest.tables.ent_body_weight).toMatchObject([{ weight: null }]));
  });

  it('refuses what is not a weight', async () => {
    const { rest } = open('/progreso');
    await screen.findByText(/Anota tu peso cuando quieras/);
    note('');
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe tu peso.');
    fireEvent.change(screen.getByLabelText('Peso (lb)'), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar peso' }));
    expect(screen.getByRole('alert')).toBeVisible();
    expect(rest.tables.ent_body_weight).toEqual([]);
  });

  it('shows what was noted in the other unit', async () => {
    open('/progreso', { ent_body_weight: [{ date: today, version: 1, weight: 80, unit: 'kg' }] });
    expect(await screen.findByText('176.4 lb')).toBeVisible();
  });
});

describe('sets by muscle', () => {
  it('go by the muscle of now, this week and the one before', () => {
    const exercises = [{ id: 'x', muscle: 'back' }, { id: 'y', muscle: 'chest' }] as Exercise[];
    const row = (date: string, exerciseId: string, sets: number) => ({ id: date + exerciseId, date, exerciseId, sets });
    const rows = [row('2027-03-01', 'x', 3), row('2027-03-07', 'y', 4), row('2027-02-28', 'x', 5), row('2027-02-21', 'x', 9), row('2027-03-08', 'x', 9)];
    expect(setsByMuscle(rows, exercises, '2027-03-03')).toEqual([
      { muscle: 'chest', now: 4, before: 0 },
      { muscle: 'back', now: 3, before: 5 },
    ]);
  });

  it('are shown in Progreso', async () => {
    open('/progreso', { ent_workouts: [workout('now', monday(today)), ...weeksBefore(1)] });
    const row = (await screen.findByRole('rowheader', { name: 'Pecho' })).closest('tr')!;
    expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['3', '3']);
  });
});

describe('the backup', () => {
  it('downloads the account and says when it was made', async () => {
    const files: Blob[] = [];
    const names: string[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (files.push(b), 'blob:x'), revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    const { rest } = open('/ajustes');
    expect(await screen.findByText('Todavía no has hecho ninguna.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Descargar copia' }));
    expect(await screen.findByText(/Copia enviada a descargar/)).toBeVisible();
    expect(names).toEqual([`mi-entreno-${today}.json`]);
    expect(files).toHaveLength(1);
    expect(await screen.findByText(/^Última copia/)).toBeVisible();

    await setOnline(rest, false);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar copia' }));
    expect(await screen.findByText(/No se pudo hacer la copia/)).toBeVisible();
    expect(files).toHaveLength(1);
    click.mockRestore();
  });
});
