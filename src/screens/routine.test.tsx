import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { unsavedState } from '@/lib/unsaved';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';

const config = { ok: true, url: 'https://example.supabase.co', key: 'test-key' } as const;

const item = (id: string, session_id: string, exercise_id: string, position: number) => ({
  id,
  session_id,
  exercise_id,
  position,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: null,
});

const sessionRow = (id: string, name: string) => ({ id, name, optional: false, archived_at: null });

const data = () => ({
  ent_settings: [{ unit: 'lb', rest_seconds: 90 }],
  ent_exercises: [
    exerciseRow('press', 'Press de banca'),
    exerciseRow('curl', 'Curl martillo', { muscle: 'biceps' }),
    exerciseRow('plank', 'Plancha', { muscle: 'abs', measure: 'seconds' }),
  ],
  ent_sessions: [sessionRow('push', 'Empuje'), sessionRow('legs', 'Pierna')],
  ent_session_items: [item('1', 'push', 'press', 1), item('2', 'push', 'curl', 2)],
  ent_week: [
    { weekday: 1, session_id: 'push' },
    { weekday: 4, session_id: 'push' },
  ],
});

async function setup(rest = createFakeRest(data())) {
  const fake = createFakeAuth(session);
  render(<App config={config} client={{ ...fake.client, ...rest.client }} />);
  await screen.findByRole('navigation');
  const user = userEvent.setup();
  const click = (name: string | RegExp, scope = screen as Pick<typeof screen, 'getByRole'>) =>
    user.click(scope.getByRole('button', { name }));
  return { rest, user, click, fake };
}

const open = (path: string) => window.history.replaceState(null, '', path);
const dialog = () => within(screen.getByRole('dialog'));
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const day = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const heading = () => screen.getByRole('heading', { level: 1 });
const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const names = () => screen.queryAllByRole('listitem').map((li) => li.querySelector('.name')!.textContent);
const items = (rest: ReturnType<typeof createFakeRest>, id = 'push') =>
  rest.tables.ent_session_items.filter((i) => i.session_id === id);
const saved = () => screen.findByText('Guardado');

beforeEach(() => open('/rutina'));
afterEach(() => vi.restoreAllMocks());

describe('the week', () => {
  it('shows the seven days, with Descanso in the empty ones', async () => {
    await setup();
    expect(within(screen.getAllByRole('list')[0]!).getAllByRole('listitem')).toHaveLength(7);
    expect(day('Lunes')).toHaveTextContent('Empuje · 2 ejercicios');
    expect(day('Martes')).toHaveTextContent('Descanso');
    expect(day('Domingo')).toHaveTextContent('Descanso');
  });

  it('creates a session from an empty day and puts it there', async () => {
    const { rest, user, click } = await setup();
    await user.click(day('Martes'));
    await user.type(dialog().getByLabelText('Nueva sesión'), 'Tirón');
    await click('Crear sesión', dialog());
    await waitFor(() => expect(heading()).toHaveFocus());
    expect(heading()).toHaveTextContent('Tirón');
    const created = rest.tables.ent_sessions.find((s) => s.name === 'Tirón')!;
    expect(rest.tables.ent_week).toContainEqual({ weekday: 2, session_id: created.id });
    expect(screen.getByText('Todavía no tiene ejercicios.')).toBeInTheDocument();
  });

  it('asks for a name, and keeps it when it is taken', async () => {
    const { rest, user, click } = await setup();
    await user.click(day('Martes'));
    await click('Crear sesión', dialog());
    expect(dialog().getByRole('alert')).toHaveTextContent('Escribe un nombre.');
    await user.type(dialog().getByLabelText('Nueva sesión'), ' empuje ');
    await click('Crear sesión', dialog());
    expect(await dialog().findByText('Ya tienes una sesión con ese nombre.')).toBeInTheDocument();
    expect(dialog().getByLabelText('Nueva sesión')).toHaveValue(' empuje ');
    expect(rest.tables.ent_sessions).toHaveLength(2);
  });

  it('does not create a session twice when an answer is lost', async () => {
    const { rest, user, click } = await setup();
    await user.click(day('Martes'));
    await user.type(dialog().getByLabelText('Nueva sesión'), 'Tirón');
    rest.lose('ent_set_day');
    await click('Crear sesión', dialog());
    expect(await dialog().findByRole('alert')).toHaveTextContent('No sabemos si se guardó.');
    await click('Crear sesión', dialog());
    await gone();
    expect(rest.tables.ent_sessions.filter((s) => s.name === 'Tirón')).toHaveLength(1);
  });

  it('chooses an existing session for a day, or rest', async () => {
    const { rest, user, click } = await setup();
    await user.click(day('Martes'));
    await click('Pierna', dialog());
    await gone();
    await waitFor(() => expect(day('Martes')).toHaveTextContent('Pierna · 0 ejercicios'));
    await waitFor(() => expect(day('Martes')).toHaveFocus());

    await user.click(day('Martes'));
    await click('Cambiar este día');
    expect(dialog().getByRole('button', { name: 'Pierna' })).toHaveAttribute('aria-pressed', 'true');
    await click('Descanso', dialog());
    await gone();
    await waitFor(() => expect(day('Martes')).toHaveTextContent('Descanso'));
    expect(rest.tables.ent_week.map((d) => d.weekday)).toEqual([1, 4]);
  });

  it('goes to the other session when a day changes from its screen', async () => {
    const { user, click } = await setup();
    await user.click(day('Lunes'));
    await click('Cambiar este día');
    await click('Pierna', dialog());
    await waitFor(() => expect(heading()).toHaveTextContent('Pierna'));
    await gone();
  });

  it('says the other days that share the session', async () => {
    const { user } = await setup();
    await user.click(day('Lunes'));
    expect(await screen.findByText('También la usas el jueves.')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/rutina/push');
  });

  it('offers to change the day only while the day has this session', async () => {
    open('/rutina/legs?dia=1');
    await setup();
    expect(screen.queryByRole('button', { name: 'Cambiar este día' })).not.toBeInTheDocument();
  });

  it('goes back to the week when the day is left to rest from its session', async () => {
    const { user, click } = await setup();
    await user.click(day('Lunes'));
    await click('Cambiar este día');
    await click('Descanso', dialog());
    // The address changes before the week is on screen.
    await waitFor(() => expect(heading()).toHaveTextContent('Rutina'));
    await waitFor(() => expect(heading()).toHaveFocus());
    expect(day('Lunes')).toHaveTextContent('Descanso');
    expect(window.location.pathname).toBe('/rutina');
  });

  it('returns to the week from a session that is not there', async () => {
    open('/rutina/nothing');
    await setup();
    await waitFor(() => expect(window.location.pathname).toBe('/rutina'));
  });
});

describe('a session', () => {
  beforeEach(() => open('/rutina/push?dia=1'));

  it('adds an exercise from the list, and one created on the spot', async () => {
    const { rest, user, click } = await setup();
    await click('Agregar ejercicio');
    await user.type(dialog().getByRole('searchbox', { name: 'Buscar ejercicio' }), 'plan');
    await click(/^Plancha/, dialog());
    await gone();
    await saved();
    expect(row('Plancha')).toHaveTextContent('3 series de 30 a 60 s');
    expect(items(rest)).toHaveLength(3);
    expect(items(rest)[2]).toMatchObject({ exercise_id: 'plank', sets: 3, reps_min: 30, reps_max: 60 });

    await click('Agregar ejercicio');
    await click('Crear uno nuevo', dialog());
    await user.type(dialog().getByLabelText('Nombre'), 'Paseo del granjero');
    await click('Más opciones', dialog());
    await click('Metros', dialog());
    await click('Guardar ejercicio', dialog());
    await gone();
    await saved();
    expect(row('Paseo del granjero')).toHaveTextContent('3 series de 20 a 40 m');
    expect(items(rest)).toHaveLength(4);
    // The ids of the ones already there stay.
    expect(items(rest).slice(0, 2).map((i) => i.id)).toEqual(['1', '2']);
  });

  it('does not offer an exercise already in the session', async () => {
    const { click } = await setup();
    await click('Agregar ejercicio');
    await click('Crear uno nuevo', dialog());
    expect(dialog().getByRole('heading', { name: 'Crear ejercicio' })).toHaveFocus();
    await click('Volver a la lista', dialog());
    expect(dialog().getByRole('heading', { name: 'Agregar ejercicio' })).toHaveFocus();
    expect(dialog().getByRole('button', { name: /^Plancha/ })).toBeInTheDocument();
    expect(dialog().queryByRole('button', { name: /^Press de banca/ })).not.toBeInTheDocument();
  });

  it('says when it holds no more exercises', async () => {
    const seed = data();
    for (let i = 3; i <= 19; i++) {
      seed.ent_exercises.push(exerciseRow(`e${i}`, `Ejercicio ${i}`));
      seed.ent_session_items.push(item(String(i), 'push', `e${i}`, i));
    }
    const { click } = await setup(createFakeRest(seed));
    await click('Agregar ejercicio');
    await click(/^Plancha/, dialog());
    await gone();
    expect(screen.queryByRole('button', { name: 'Agregar ejercicio' })).not.toBeInTheDocument();
    expect(screen.getByText('Una sesión admite hasta 20 ejercicios.')).toBeInTheDocument();
  });

  it('changes sets, range and rest, and never leaves the minimum above the maximum', async () => {
    const { rest, user, click } = await setup();
    await click('Más series de Press de banca');
    expect(row('Press de banca')).toHaveTextContent('4 series de 8 a 12');
    await click('Menos series de Press de banca');
    await click('Menos series de Press de banca');
    await click('Menos series de Press de banca');
    await click('Menos series de Press de banca');
    expect(row('Press de banca')).toHaveTextContent('1 serie de 8 a 12');
    expect(screen.getByRole('button', { name: 'Menos series de Press de banca' })).toHaveAttribute('aria-disabled', 'true');

    await user.click(row('Press de banca'));
    for (let i = 0; i < 5; i++) await click('Más repeticiones mínimas', dialog());
    expect(dialog().getByRole('group', { name: 'Repeticiones máximas' })).toHaveTextContent('13');
    for (let i = 0; i < 2; i++) await click('Menos repeticiones máximas', dialog());
    expect(dialog().getByRole('group', { name: 'Repeticiones mínimas' })).toHaveTextContent('11');

    expect(dialog().queryByRole('group', { name: 'Descanso propio' })).not.toBeInTheDocument();
    await click('Propio', dialog());
    await click('Más descanso', dialog());
    expect(dialog().getByRole('group', { name: 'Descanso propio' })).toHaveTextContent('1:45');
    await click('Cerrar', dialog());
    await waitFor(() => expect(row('Press de banca')).toHaveFocus());
    expect(row('Press de banca')).toHaveTextContent('1 serie de 11 · descanso 1:45');
    await waitFor(() => expect(items(rest)[0]).toMatchObject({ sets: 1, reps_min: 11, reps_max: 11, rest_seconds: 105 }));

    await user.click(row('Press de banca'));
    await click('El habitual', dialog());
    await waitFor(() => expect(items(rest)[0]!.rest_seconds).toBeNull());
  });

  it('steps seconds by five', async () => {
    const seed = data();
    seed.ent_session_items = [item('1', 'push', 'plank', 1)];
    Object.assign(seed.ent_session_items[0]!, { reps_min: 30, reps_max: 60 });
    const { user, click } = await setup(createFakeRest(seed));
    await user.click(row('Plancha'));
    await click('Más segundos mínimos', dialog());
    expect(dialog().getByRole('group', { name: 'Segundos mínimos' })).toHaveTextContent('35');
  });

  it('keeps the last number when + is touched many times on a slow connection', async () => {
    const { rest, click } = await setup();
    const held = rest.hold('ent_save_session');
    for (let i = 0; i < 4; i++) await click('Más series de Press de banca');
    expect(row('Press de banca')).toHaveTextContent('7 series');
    expect(screen.getByText('Guardando')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archivar sesión' })).toBeDisabled();
    await act(async () => held.release());
    await saved();
    expect(items(rest)[0]!.sets).toBe(7);
  });

  it('says why it could not save and tries again', async () => {
    const { rest, click } = await setup();
    rest.fail('ent_save_session', { code: '', message: 'gateway' });
    await click('Más series de Press de banca');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No sabemos si se guardó. Puedes reintentarlo sin riesgo.',
    );
    expect(row('Press de banca')).toHaveTextContent('4 series');
    await click('Reintentar');
    // The button goes; the focus stays with what it was about.
    expect(screen.getByText(/^Guarda(ndo|do)$/)).toHaveFocus();
    await saved();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(items(rest)[0]!.sets).toBe(4);
  });

  it('moves an exercise up and down with buttons', async () => {
    const { rest, user, click } = await setup();
    await user.click(row('Press de banca'));
    expect(dialog().getByRole('button', { name: 'Subir' })).toHaveAttribute('aria-disabled', 'true');
    await click('Bajar', dialog());
    expect(dialog().getByRole('button', { name: 'Bajar' })).toHaveFocus();
    await click('Cerrar', dialog());
    expect(names()).toEqual(['Curl martillo', 'Press de banca']);
    expect(row('Press de banca')).toHaveFocus();
    await waitFor(() => expect(items(rest).map((i) => i.id)).toEqual(['2', '1']));

    await user.click(row('Press de banca'));
    await click('Subir', dialog());
    expect(names()).toEqual(['Press de banca', 'Curl martillo']);
  });

  it('removes an exercise and lets it be undone', async () => {
    const { rest, user, click } = await setup();
    await user.click(row('Press de banca'));
    await click('Quitar', dialog());
    await gone();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Deshacer' })).toHaveFocus());
    expect(names()).toEqual(['Curl martillo']);
    await waitFor(() => expect(items(rest)).toHaveLength(1));
    await click('Deshacer');
    await waitFor(() => expect(row('Press de banca')).toHaveFocus());
    expect(names()).toEqual(['Press de banca', 'Curl martillo']);
    await waitFor(() => expect(items(rest).map((i) => i.id)).toEqual(['1', '2']));
  });

  it('marks a session as optional', async () => {
    const { rest, user } = await setup();
    const box = screen.getByRole('checkbox', { name: 'Opcional' });
    expect(box).toHaveAccessibleDescription('No cuenta para la constancia');
    await user.click(box);
    await saved();
    expect(rest.tables.ent_sessions[0]).toMatchObject({ optional: true });
    await user.click(screen.getByRole('link', { name: 'Semana' }));
    expect(day('Lunes')).toHaveTextContent('Opcional');
  });

  it('archives a session after confirming, and its days become rest', async () => {
    const { rest, click } = await setup();
    await click('Archivar sesión');
    expect(dialog().getByText(/el lunes y el jueves quedan de descanso/)).toBeInTheDocument();
    await click('Cerrar', dialog());
    expect(rest.names()).not.toContain('ent_archive_session');

    await click('Archivar sesión');
    await click('Archivar', dialog());
    await gone();
    await waitFor(() => expect(heading()).toHaveTextContent('Rutina'));
    await waitFor(() => expect(heading()).toHaveFocus());
    expect(day('Lunes')).toHaveTextContent('Descanso');
    expect(day('Jueves')).toHaveTextContent('Descanso');
    expect(window.location.pathname).toBe('/rutina');
  });
});

describe('adding from the exercise list', () => {
  beforeEach(() => open('/rutina?ver=ejercicios'));

  it('adds the exercise to the chosen session and opens it', async () => {
    const { rest, user, click } = await setup();
    await user.click(row('Plancha'));
    await click('Agregar a una sesión', dialog());
    await click(/^Pierna/, dialog());
    await waitFor(() => expect(heading()).toHaveTextContent('Pierna'));
    await saved();
    expect(items(rest, 'legs')).toMatchObject([{ exercise_id: 'plank' }]);
  });

  it('does not offer a session that already has it', async () => {
    const { rest, user, click } = await setup();
    await user.click(row('Press de banca'));
    await click('Agregar a una sesión', dialog());
    const taken = dialog().getByRole('button', { name: /^Empuje/ });
    expect(taken).toHaveTextContent('Ya está');
    expect(taken).toBeDisabled();
    expect(rest.names()).not.toContain('ent_save_session');
  });

  it('waits until there are no unsaved changes', async () => {
    const { user } = await setup();
    await user.click(row('Press de banca'));
    await user.type(dialog().getByLabelText('Nombre'), ' x');
    expect(dialog().getByRole('button', { name: 'Agregar a una sesión' })).toBeDisabled();
  });
});

describe('a save that fails after leaving the session', () => {
  const NOT_SAVED = 'No se guardaron los cambios de Empuje.';

  /** Changes Empuje and leaves before the answer, which refuses it. */
  async function failAway(seed = createFakeRest(data())) {
    open('/rutina/push?dia=1');
    const all = await setup(seed);
    const held = all.rest.hold('ent_save_session');
    all.rest.fail('ent_save_session');
    await all.click('Más series de Press de banca');
    await all.user.click(screen.getByRole('link', { name: 'Semana' }));
    return { ...all, held };
  }

  it('says so wherever you are, with a retry and the way back', async () => {
    const { rest, user, click, held } = await failAway();
    await act(async () => held.release());
    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_SAVED);
    await user.click(screen.getByRole('link', { name: 'Ver sesión' }));
    expect(window.location.pathname).toBe('/rutina/push');
    // Its own screen says it already.
    expect(screen.queryByText(NOT_SAVED)).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Semana' }));
    await click('Reintentar');
    expect(heading()).toHaveFocus();
    await waitFor(() => expect(items(rest)[0]!.sets).toBe(4));
    expect(screen.queryByText(NOT_SAVED)).not.toBeInTheDocument();
  });

  it('says once that the session no longer exists, and drops the changes', async () => {
    const { rest, click, held } = await failAway();
    rest.tables.ent_sessions[0]!.archived_at = '2027-01-01T00:00:00Z';
    await act(async () => held.release());
    const GONE = 'Empuje ya no existe. Se descartaron sus cambios.';
    expect(await screen.findByRole('alert')).toHaveTextContent(GONE);
    expect(screen.queryByText(NOT_SAVED)).not.toBeInTheDocument();
    expect(leaving()).toBe(false);
    await click('Cerrar aviso');
    expect(screen.queryByText(GONE)).not.toBeInTheDocument();
    expect(heading()).toHaveFocus();
  });
});

/** Whether the browser would ask before reloading or closing. */
const leaving = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

describe('unsaved changes', () => {
  beforeEach(() => open('/rutina/push?dia=1'));

  it('make the browser ask before the page goes, and only while there are any', async () => {
    const { rest, click } = await setup();
    expect(leaving()).toBe(false);
    const held = rest.hold('ent_save_session');
    rest.fail('ent_save_session');
    await click('Más series de Press de banca');
    expect(leaving()).toBe(true);
    await act(async () => held.release());
    await screen.findByRole('alert');
    expect(leaving()).toBe(true);
    await click('Reintentar');
    await saved();
    await waitFor(() => expect(leaving()).toBe(false));
  });

  it('are asked about before signing out', async () => {
    const { rest, user, click, fake } = await setup();
    const held = rest.hold('ent_save_session');
    await click('Más series de Press de banca');
    await user.click(screen.getByRole('link', { name: 'Hoy' }));
    await user.click(screen.getByRole('link', { name: 'Ajustes' }));
    await click('Salir de la sesión');
    expect(dialog().getByText(/Se perderán los cambios sin guardar de Empuje/)).toBeInTheDocument();
    await click('Cerrar', dialog());
    expect(fake.auth.signOut).not.toHaveBeenCalled();
    await click('Salir de la sesión');
    await click('Salir sin guardar', dialog());
    await waitFor(() => expect(fake.auth.signOut).toHaveBeenCalled());
    expect(leaving()).toBe(false);
    await act(async () => held.release());
  });

  it('are not asked about when there are none', async () => {
    const { user, click, fake } = await setup();
    await user.click(screen.getByRole('link', { name: 'Hoy' }));
    await user.click(screen.getByRole('link', { name: 'Ajustes' }));
    await click('Salir de la sesión');
    await waitFor(() => expect(fake.auth.signOut).toHaveBeenCalled());
  });
});

describe('details of a session', () => {
  beforeEach(() => open('/rutina/push?dia=1'));

  it('keeps the save state, and the focus, inside the sheet of an exercise', async () => {
    const { rest, user, click } = await setup();
    rest.fail('ent_save_session');
    await user.click(row('Press de banca'));
    await click('Más repeticiones máximas', dialog());
    expect(await dialog().findByRole('alert')).toHaveTextContent('No se pudo guardar.');
    await click('Reintentar', dialog());
    expect(dialog().getByText(/^Guarda(ndo|do)$/)).toHaveFocus();
    expect(await dialog().findByText('Guardado')).toBeInTheDocument();
  });

  it('writes no rest without repeating itself', async () => {
    const seed = data();
    Object.assign(seed.ent_session_items[0]!, { rest_seconds: 0 });
    await setup(createFakeRest(seed));
    expect(row('Press de banca')).toHaveTextContent('3 series de 8 a 12 · sin descanso');
  });

  it('marks the exercise that was archived elsewhere and keeps it from saving', async () => {
    const { rest, click, user } = await setup();
    rest.tables.ent_exercises.find((e) => e.id === 'curl')!.archived_at = '2027-01-01T00:00:00Z';
    rest.fail('ent_save_session', { code: 'P0001', message: 'not_found' });
    await click('Más series de Press de banca');
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo de esta sesión ya no está.');
    expect(row('Curl martillo')).toHaveTextContent('Archivado: quítalo para guardar.');
    expect(row('Press de banca')).not.toHaveTextContent('Archivado');
    await user.click(row('Curl martillo'));
    await click('Quitar', dialog());
    await saved();
    expect(items(rest).map((i) => i.exercise_id)).toEqual(['press']);
  });

  it('keeps a half-written new exercise when going back to the list', async () => {
    const { user, click } = await setup();
    await click('Agregar ejercicio');
    await click('Crear uno nuevo', dialog());
    await user.type(dialog().getByLabelText('Nombre'), 'Remo del faro');
    await click('Espalda', dialog());
    await click('Volver a la lista', dialog());
    expect(dialog().getByRole('searchbox', { name: 'Buscar ejercicio' })).toBeInTheDocument();
    await click('Crear uno nuevo', dialog());
    expect(dialog().getByLabelText('Nombre')).toHaveValue('Remo del faro');
    expect(dialog().getByRole('button', { name: 'Espalda' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('renaming a session', () => {
  beforeEach(() => open('/rutina/push?dia=1'));

  const name = () => dialog().getByLabelText('Nombre');
  const rename = async (user: ReturnType<typeof userEvent.setup>, to: string) => {
    await user.clear(name());
    if (to) await user.type(name(), to);
    await user.click(dialog().getByRole('button', { name: 'Guardar nombre' }));
  };

  it('changes the name without losing the edits still being saved', async () => {
    const { rest, user, click } = await setup();
    const held = rest.hold('ent_save_session');
    await click('Más series de Press de banca');
    await click('Cambiar nombre');
    expect(name()).toHaveValue('Empuje');
    expect(name()).toHaveAttribute('maxlength', '40');
    await rename(user, '  Pecho y hombro ');
    await gone();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cambiar nombre' })).toHaveFocus());
    expect(heading()).toHaveTextContent('Pecho y hombro');
    await act(async () => held.release());
    await saved();
    expect(rest.tables.ent_sessions[0]).toMatchObject({ name: 'Pecho y hombro' });
    expect(items(rest)[0]!.sets).toBe(4);
  });

  it('asks for a name, and one that no other session has', async () => {
    const { rest, user, click } = await setup();
    await click('Cambiar nombre');
    await rename(user, '');
    expect(dialog().getByRole('alert')).toHaveTextContent('Escribe un nombre.');
    await rename(user, ' PIERNA ');
    expect(dialog().getByRole('alert')).toHaveTextContent('Ya tienes una sesión con ese nombre.');
    expect(name()).toHaveValue(' PIERNA ');
    expect(rest.names()).not.toContain('ent_save_session');
    // Its own, written otherwise, is free.
    await rename(user, 'EMPUJE');
    await gone();
    expect(heading()).toHaveTextContent('EMPUJE');
  });
});

describe('sessions on no day', () => {
  it('are listed under the week, each opening its session', async () => {
    const { user } = await setup();
    expect(screen.getByRole('heading', { name: 'Sin día' })).toBeInTheDocument();
    await user.click(row('Pierna'));
    expect(window.location.pathname).toBe('/rutina/legs');
  });

  it('have no list when every session has a day', async () => {
    const seed = data();
    seed.ent_week.push({ weekday: 2, session_id: 'legs' });
    await setup(createFakeRest(seed));
    expect(screen.queryByRole('heading', { name: 'Sin día' })).not.toBeInTheDocument();
  });
});

const daySaves = (rest: ReturnType<typeof createFakeRest>) => rest.names().filter((name) => name === 'ent_set_day');
const sessionSaves = (rest: ReturnType<typeof createFakeRest>) =>
  rest.calls.filter((c) => c.name === 'ent_save_session').map((c) => c.args);
const sentSets = (rest: ReturnType<typeof createFakeRest>) =>
  sessionSaves(rest).map((args) => [args.p_revision, (args.p_items as { sets: number }[])[0]!.sets]);
const readAgain = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));
/** Another device saves Empuje: its first exercise ends with these sets. */
function elsewhere(rest: ReturnType<typeof createFakeRest>, sets: number) {
  const push = rest.tables.ent_sessions[0]! as { revision?: number };
  push.revision = (push.revision ?? 1) + 1;
  items(rest)[0]!.sets = sets;
}

describe('the update notice', () => {
  it('learns of the changes that are not saved, and of those that failed', async () => {
    open('/rutina/push?dia=1');
    const { rest, click } = await setup();
    expect(unsavedState()).toBe('none');
    const first = rest.hold('ent_save_session');
    rest.fail('ent_save_session');
    await click('Más series de Press de banca');
    expect(unsavedState()).toBe('saving');
    await act(async () => first.release());
    await screen.findByRole('alert');
    expect(unsavedState()).toBe('failed');
    // Trying again does not take the explanation away and back.
    const again = rest.hold('ent_save_session');
    await click('Reintentar');
    expect(unsavedState()).toBe('failed');
    await act(async () => again.release());
    await saved();
    expect(unsavedState()).toBe('none');
  });
});

describe('a session changed on another device', () => {
  const CHANGED = 'Empuje cambió en otro dispositivo.';
  const more = 'Más series de Press de banca';

  beforeEach(() => open('/rutina/push?dia=1'));

  async function conflicted() {
    const all = await setup();
    elsewhere(all.rest, 9);
    await all.click(more);
    expect(await screen.findByRole('alert')).toHaveTextContent(CHANGED);
    return all;
  }

  it('keeps the changes, says so, and sends nothing until asked', async () => {
    const { rest, click } = await conflicted();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(row('Press de banca')).toHaveTextContent('4 series');
    await click(more);
    await readAgain();
    expect(row('Press de banca')).toHaveTextContent('5 series');
    expect(sentSets(rest)).toEqual([[1, 4]]);
    expect(items(rest)[0]!.sets).toBe(9);
    expect(leaving()).toBe(true);
  });

  it('saves mine over the version now read when asked', async () => {
    const { rest, click } = await conflicted();
    await click('Usar mis cambios');
    expect(screen.getByText(/^Guarda(ndo|do)$/)).toHaveFocus();
    await saved();
    expect(sentSets(rest)).toEqual([
      [1, 4],
      [2, 4],
    ]);
    expect(items(rest)[0]!.sets).toBe(4);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('drops mine and shows theirs when asked', async () => {
    const { rest, click } = await conflicted();
    await click('Descartar los míos');
    expect(row('Press de banca')).toHaveTextContent('9 series');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument();
    expect(leaving()).toBe(false);
    expect(sessionSaves(rest)).toHaveLength(1);
  });

  it('offers the same choices inside the sheet of an exercise', async () => {
    const { rest, user, click } = await setup();
    elsewhere(rest, 9);
    await user.click(row('Press de banca'));
    await click('Más repeticiones máximas', dialog());
    expect(await dialog().findByRole('alert')).toHaveTextContent(CHANGED);
    await click('Descartar los míos', dialog());
    expect(dialog().getByRole('group', { name: 'Repeticiones máximas' })).toHaveTextContent('12');
  });

  it('does not rebase pending changes on what a refresh brings', async () => {
    const { rest, click } = await setup();
    rest.fail('ent_save_session');
    await click(more);
    await screen.findByRole('alert');
    elsewhere(rest, 9);
    await readAgain();
    expect(row('Press de banca')).toHaveTextContent('4 series');
    await click('Reintentar');
    expect(await screen.findByText(CHANGED)).toBeInTheDocument();
    expect(sentSets(rest)).toEqual([
      [1, 4],
      [1, 4],
    ]);
    expect(items(rest)[0]!.sets).toBe(9);
  });

  it.each(['Usar mis cambios', 'Descartar los míos'])('offers "%s" from the other screens too', async (choice) => {
    const { rest, user, click } = await setup();
    elsewhere(rest, 9);
    const held = rest.hold('ent_save_session');
    await click(more);
    await user.click(screen.getByRole('link', { name: 'Semana' }));
    await act(async () => held.release());
    expect(await screen.findByRole('alert')).toHaveTextContent(CHANGED);
    expect(screen.getByRole('link', { name: 'Ver sesión' })).toBeInTheDocument();
    await click(choice);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(heading()).toHaveFocus();
    await waitFor(() => expect(items(rest)[0]!.sets).toBe(choice === 'Usar mis cambios' ? 4 : 9));
    await waitFor(() => expect(leaving()).toBe(false));
  });
});

describe('a save whose answer was lost', () => {
  const more = 'Más series de Press de banca';

  beforeEach(() => open('/rutina/push?dia=1'));

  /** A first change whose answer never comes, saved or not. */
  async function unanswered(arrived: boolean) {
    const all = await setup();
    if (arrived) all.rest.lose('ent_save_session');
    else all.rest.fail('ent_save_session', { code: '', message: 'gateway' });
    await all.click(more);
    await screen.findByRole('alert');
    return all;
  }

  it.each([
    [true, 2],
    [false, 1],
  ])('reads first, and sends only the newest (arrived: %s)', async (arrived, base) => {
    const { rest, click } = await unanswered(arrived);
    const before = rest.calls.length;
    await click(more);
    await saved();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(rest.names(before).slice(0, 2)).toEqual(['ent_load', 'ent_save_session']);
    expect(sentSets(rest)).toEqual([
      [1, 4],
      [base, 5],
    ]);
    expect(items(rest)[0]!.sets).toBe(5);
  });

  it('sends nothing when it had arrived and nothing changed since', async () => {
    const { rest, click } = await unanswered(true);
    await click('Reintentar');
    await saved();
    expect(sessionSaves(rest)).toHaveLength(1);
    expect(row('Press de banca')).toHaveTextContent('4 series');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(leaving()).toBe(false));
  });

  it('shows what had arrived even if the screen never read it', async () => {
    const { rest, click } = await setup();
    rest.lose('ent_save_session');
    rest.fail('ent_load');
    await click(more);
    await screen.findByText(/No sabemos si se guardó/);
    await click('Reintentar');
    await saved();
    expect(row('Press de banca')).toHaveTextContent('4 series');
    expect(sessionSaves(rest)).toHaveLength(1);
  });

  it.each(['', '57014'])('stays unsaved, sending nothing, while it cannot read (code "%s")', async (code) => {
    const { rest, click } = await unanswered(true);
    rest.fail('ent_load', { code, message: 'no read' });
    await click(more);
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
    expect(sessionSaves(rest)).toHaveLength(1);
    expect(row('Press de banca')).toHaveTextContent('5 series');
    await click('Reintentar');
    await saved();
    expect(sentSets(rest)).toEqual([
      [1, 4],
      [2, 5],
    ]);
  });

  it('never writes a change that was undone', async () => {
    const { rest, user, click } = await setup();
    rest.fail('ent_save_session', { code: '', message: 'gateway' });
    await user.click(row('Press de banca'));
    await click('Quitar', dialog());
    await screen.findByRole('alert');
    rest.fail('ent_save_session', { code: '', message: 'gateway' });
    await click('Deshacer');
    await screen.findByRole('button', { name: 'Reintentar' });
    await waitFor(() => expect(sessionSaves(rest)).toHaveLength(2));
    expect((sessionSaves(rest)[1]!.p_items as unknown[]).length).toBe(2);
    expect(items(rest)).toHaveLength(2);
  });

  it('notices what another device saved after it, and sends nothing', async () => {
    const { rest, click } = await unanswered(true);
    elsewhere(rest, 9);
    await click(more);
    expect(await screen.findByText('Empuje cambió en otro dispositivo.')).toBeInTheDocument();
    expect(sessionSaves(rest)).toHaveLength(1);
    expect(items(rest)[0]!.sets).toBe(9);
    await click('Usar mis cambios');
    await saved();
    expect(items(rest)[0]!.sets).toBe(5);
  });

  it('keeps asking while it is in doubt', async () => {
    const { rest, click } = await unanswered(true);
    rest.fail('ent_save_session', { code: '', message: 'gateway' });
    await click(more);
    await screen.findByRole('alert');
    await click('Reintentar');
    await saved();
    expect(items(rest)[0]!.sets).toBe(5);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('a rename that the database refuses', () => {
  beforeEach(() => open('/rutina/push?dia=1'));

  it('is saved with the rest once the name is free', async () => {
    const { rest, user, click } = await setup();
    // Another device takes the name after this one read the list.
    rest.tables.ent_sessions.push(sessionRow('other', 'Torso'));
    await click('Cambiar nombre');
    await user.clear(dialog().getByLabelText('Nombre'));
    await user.type(dialog().getByLabelText('Nombre'), 'Torso');
    await click('Guardar nombre', dialog());
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tienes una sesión con ese nombre.');
    await click('Más series de Press de banca');
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tienes una sesión con ese nombre.');
    await click('Cambiar nombre');
    await user.clear(dialog().getByLabelText('Nombre'));
    await user.type(dialog().getByLabelText('Nombre'), 'Torso fuerte');
    await click('Guardar nombre', dialog());
    await saved();
    expect(rest.tables.ent_sessions[0]).toMatchObject({ name: 'Torso fuerte' });
    expect(items(rest)[0]!.sets).toBe(4);
  });
});

describe('creating a session that half failed', () => {
  async function creating(name = 'Tirón') {
    const all = await setup();
    await all.user.click(day('Martes'));
    await all.user.type(dialog().getByLabelText('Nueva sesión'), name);
    return all;
  }
  const field = () => dialog().getByLabelText('Nueva sesión');

  it.each(['ent_set_day', 'ent_save_session'])('only does what is missing after a lost answer of %s', async (lost) => {
    const { rest, click } = await creating();
    rest.lose(lost);
    await click('Crear sesión', dialog());
    await dialog().findByRole('alert');
    // It exists, so its name is settled.
    expect(field()).toBeDisabled();
    expect(field()).toHaveValue('Tirón');
    // Another device fills it meanwhile.
    const id = sessionSaves(rest)[0]!.p_id;
    rest.tables.ent_session_items.push(item('9', String(id), 'plank', 1));
    await click('Crear sesión', dialog());
    await gone();
    expect(sessionSaves(rest)).toHaveLength(1);
    expect(daySaves(rest)).toHaveLength(1);
    expect(items(rest, String(id))).toHaveLength(1);
    expect(rest.tables.ent_week).toContainEqual({ weekday: 2, session_id: id });
  });

  it('does not write the day again, even if it has changed elsewhere since', async () => {
    const { rest, click } = await creating();
    rest.lose('ent_set_day');
    await click('Crear sesión', dialog());
    await dialog().findByRole('alert');
    rest.tables.ent_week = rest.tables.ent_week.map((d) => (d.weekday === 2 ? { ...d, session_id: 'legs' } : d));
    await readAgain();
    await click('Crear sesión', dialog());
    await gone();
    expect(daySaves(rest)).toHaveLength(1);
    expect(rest.tables.ent_week).toContainEqual({ weekday: 2, session_id: 'legs' });
  });

  it('keeps the name while it does not know whether it was created', async () => {
    const { rest, click } = await creating();
    rest.lose('ent_save_session');
    rest.fail('ent_load');
    await click('Crear sesión', dialog());
    await dialog().findByRole('alert');
    expect(field()).toBeDisabled();
    // Another device fills it, unknown to this one.
    const id = String(sessionSaves(rest)[0]!.p_id);
    rest.tables.ent_session_items.push(item('9', id, 'plank', 1));
    await click('Crear sesión', dialog());
    await gone();
    expect(sessionSaves(rest).map((args) => args.p_revision)).toEqual([0, 0]);
    expect(daySaves(rest)).toHaveLength(1);
    expect(items(rest, id)).toHaveLength(1);
    expect(rest.tables.ent_week).toContainEqual({ weekday: 2, session_id: id });
  });

  it('frees the name once the retry shows it was never created', async () => {
    const { rest, click } = await creating();
    rest.fail('ent_save_session', { code: '', message: 'gateway' });
    await click('Crear sesión', dialog());
    await dialog().findByRole('alert');
    expect(field()).toBeDisabled();
    rest.fail('ent_save_session', { code: '57014', message: 'timeout' });
    await click('Crear sesión', dialog());
    await dialog().findByText(/No se pudo guardar/);
    expect(field()).toBeDisabled();
    rest.tables.ent_sessions.push(sessionRow('other', 'Tirón'));
    await click('Crear sesión', dialog());
    await dialog().findByText('Ya tienes una sesión con ese nombre.');
    expect(field()).toBeEnabled();
  });

  it('does not let the name change while it is sent', async () => {
    const { rest, click } = await creating();
    const held = rest.hold('ent_save_session');
    await click('Crear sesión', dialog());
    expect(field()).toBeDisabled();
    await act(async () => held.release());
    await gone();
  });
});

describe('undoing after the exercise was archived', () => {
  it('explains instead of putting it back', async () => {
    open('/rutina/push?dia=1');
    const { rest, user, click } = await setup();
    await user.click(row('Press de banca'));
    await click('Quitar', dialog());
    await saved();
    rest.tables.ent_exercises.find((e) => e.id === 'press')!.archived_at = '2027-01-01T00:00:00Z';
    await readAgain();
    expect(
      await screen.findByText('Press de banca se archivó. Recupéralo en Ejercicios para volver a añadirlo.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument();
    expect(items(rest).map((i) => i.exercise_id)).toEqual(['curl']);
  });
});

describe('a new exercise written from the picker', () => {
  beforeEach(() => open('/rutina/push?dia=1'));
  const backdrop = () => act(async () => void fireEvent.click(screen.getByRole('dialog')));
  const search = () => dialog().getByRole('searchbox', { name: 'Buscar ejercicio' });
  const name = () => dialog().getByLabelText('Nombre');

  it('takes the name searched for until something is typed in it', async () => {
    const { user, click } = await setup();
    await click('Agregar ejercicio');
    await user.type(search(), 'Puente');
    await click('Crear uno nuevo', dialog());
    expect(name()).toHaveValue('Puente');
    await click('Volver a la lista', dialog());
    await user.type(search(), ' alto');
    await click('Crear uno nuevo', dialog());
    expect(name()).toHaveValue('Puente alto');
    await user.type(name(), ' doble');
    await click('Volver a la lista', dialog());
    await user.clear(search());
    await click('Crear uno nuevo', dialog());
    expect(name()).toHaveValue('Puente alto doble');
  });

  it('is not lost by touching outside the sheet', async () => {
    const { user, click } = await setup();
    await click('Agregar ejercicio');
    await user.type(search(), 'Puente');
    await click('Crear uno nuevo', dialog());
    // Nothing written yet.
    await backdrop();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await click('Agregar ejercicio');
    await click('Crear uno nuevo', dialog());
    await click('Espalda', dialog());
    await backdrop();
    expect(name()).toBeInTheDocument();
    await click('Volver a la lista', dialog());
    await backdrop();
    expect(search()).toBeInTheDocument();
    await click('Cerrar', dialog());
    await gone();
  });
});

describe('what the sheets say', () => {
  beforeEach(() => open('/rutina/push?dia=1'));

  it('warns that an archived session cannot be brought back yet', async () => {
    const { click } = await setup();
    await click('Archivar sesión');
    expect(dialog().getByText('Por ahora no se puede recuperar desde la app.')).toBeInTheDocument();
  });

  it('shows and announces the place of an exercise as it moves', async () => {
    const { user, click } = await setup();
    await user.click(row('Press de banca'));
    const place = dialog().getByText('Posición 1 de 2');
    expect(place).toHaveAttribute('role', 'status');
    await click('Bajar', dialog());
    expect(place).toHaveTextContent('Posición 2 de 2');
  });
});

describe('reordering the exercises by holding one', () => {
  beforeEach(() => open('/rutina/push?dia=1'));

  const finger = { pointerId: 1, isPrimary: true, button: 0, clientX: 10 };
  const HINT = 'Deja presionado un ejercicio para moverlo.';
  const NAMES = ['Press de banca', 'Curl martillo', 'Plancha'];
  const li = (name: string) => row(name).closest('li')!;
  const sets = (rest: ReturnType<typeof createFakeRest>) => sessionSaves(rest).length;
  const ids = (args: Record<string, unknown>) => (args.p_items as { id: string }[]).map((i) => i.id);

  /** Three exercises, in rows of 60 px one under another: jsdom lays nothing out. */
  async function three() {
    const seed = data();
    seed.ent_session_items.push(item('3', 'push', 'plank', 3));
    const all = await setup(createFakeRest(seed));
    screen.getAllByRole('listitem').forEach((element, i) => {
      element.getBoundingClientRect = () => new DOMRect(0, i * 60, 300, 60);
    });
    return all;
  }

  /** Presses the row of an exercise, in its middle, for this long. */
  async function hold(name: string, ms = 400) {
    const clientY = NAMES.indexOf(name) * 60 + 30;
    vi.useFakeTimers();
    fireEvent.pointerDown(row(name), { ...finger, clientY });
    await act(async () => void vi.advanceTimersByTime(ms));
    vi.useRealTimers();
    return {
      to: (y: number) => fireEvent.pointerMove(window, { ...finger, clientY: y }),
      release: () => {
        fireEvent.pointerUp(window, finger);
        fireEvent.click(row(name), { detail: 1 });
      },
    };
  }

  it('moves it where it is dropped, saving once, and says its new place', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    const { rest } = await three();
    expect(screen.getByText(HINT)).toBeInTheDocument();
    const press = await hold('Press de banca');
    expect(li('Press de banca')).toHaveClass('lifted');
    expect(vibrate).toHaveBeenCalledOnce();
    press.to(150);
    expect(li('Curl martillo').style.transform).toBe('translateY(-60px)');
    expect(li('Plancha').style.transform).toBe('translateY(-60px)');
    expect(sets(rest)).toBe(0);
    press.release();
    expect(names()).toEqual(['Curl martillo', 'Plancha', 'Press de banca']);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Press de banca, posición 3 de 3')).toHaveAttribute('role', 'status');
    await saved();
    expect(sessionSaves(rest).map(ids)).toEqual([['2', '3', '1']]);
    Reflect.deleteProperty(navigator, 'vibrate');
  });

  it('still opens an exercise with a tap', async () => {
    const { user } = await three();
    await user.click(row('Curl martillo'));
    expect(dialog().getByRole('heading', { name: 'Curl martillo' })).toBeInTheDocument();
  });

  it('lifts nothing when the finger moves to scroll', async () => {
    const { rest } = await three();
    const press = await hold('Press de banca', 200);
    press.to(50);
    await act(() => new Promise((resolve) => setTimeout(resolve, 450)));
    expect(li('Press de banca')).not.toHaveClass('lifted');
    press.to(150);
    fireEvent.pointerUp(window, finger);
    expect(names()).toEqual(NAMES);
    expect(sets(rest)).toBe(0);
  });

  it('does not start from the buttons of the sets, however long they are held', async () => {
    const { rest } = await three();
    for (const name of ['Más series de Press de banca', 'Menos series de Press de banca']) {
      vi.useFakeTimers();
      fireEvent.pointerDown(screen.getByRole('button', { name }), { ...finger, clientY: 30 });
      await act(async () => void vi.advanceTimersByTime(1000));
      vi.useRealTimers();
      expect(li('Press de banca')).not.toHaveClass('lifted');
      fireEvent.pointerUp(window, finger);
    }
    expect(sets(rest)).toBe(0);
  });

  it.each([
    ['dropped in its place', (release: () => void) => release()],
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['a cancelled pointer', () => fireEvent.pointerCancel(window, finger)],
  ])('changes and saves nothing: %s', async (how, end) => {
    const { rest } = await three();
    const press = await hold('Press de banca');
    if (how !== 'dropped in its place') press.to(150);
    end(press.release);
    expect(li('Press de banca')).not.toHaveClass('lifted');
    expect(li('Press de banca').style.transform).toBe('');
    // The release still comes after Escape.
    press.release();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(names()).toEqual(NAMES);
    expect(sets(rest)).toBe(0);
  });

  it('gives up the drag when another change arrives, moving nothing', async () => {
    const { rest } = await three();
    const press = await hold('Press de banca');
    press.to(150);
    // Another device removes the second exercise.
    rest.tables.ent_session_items = rest.tables.ent_session_items.filter((i) => i.id !== '2');
    await readAgain();
    await waitFor(() => expect(names()).toEqual(['Press de banca', 'Plancha']));
    expect(li('Press de banca')).not.toHaveClass('lifted');
    fireEvent.pointerUp(window, finger);
    expect(names()).toEqual(['Press de banca', 'Plancha']);
    expect(sets(rest)).toBe(0);
  });

  it('keeps the new order to send later when there is no connection', async () => {
    const { rest, click } = await three();
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const press = await hold('Plancha');
    press.to(10);
    press.release();
    expect(await screen.findByRole('alert')).toHaveTextContent('Necesitas conexión para guardar cambios.');
    expect(names()).toEqual(['Plancha', 'Press de banca', 'Curl martillo']);
    expect(sets(rest)).toBe(0);
    onLine.mockReturnValue(true);
    await click('Reintentar');
    await saved();
    expect(sessionSaves(rest).map(ids)).toEqual([['3', '1', '2']]);
  });

  it('says how to move one only when there are two or more', async () => {
    const seed = data();
    seed.ent_session_items = [item('1', 'push', 'press', 1)];
    await setup(createFakeRest(seed));
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });
});
