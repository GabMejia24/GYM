import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';

const config = { ok: true, url: 'https://example.supabase.co', key: 'test-key' } as const;
const TAKEN = 'Ya tienes un ejercicio con ese nombre.';

const item = (id: string, session_id: string, exercise_id: string) => ({
  id,
  session_id,
  exercise_id,
  position: 1,
  sets: 3,
  reps_min: 8,
  reps_max: 10,
  rest_seconds: null,
});

const data = () => ({
  ent_settings: [{ unit: 'lb', rest_seconds: 90 }],
  ent_exercises: [
    exerciseRow('press', 'Press de banca', { is_basic: true }),
    exerciseRow('curl', 'Curl martillo', { muscle: 'biceps', equipment: 'dumbbell', custom: true }),
    exerciseRow('old', 'Remo antiguo', { muscle: 'back', archived_at: '2027-01-01T00:00:00Z' }),
  ],
  ent_sessions: [
    { id: 'push', name: 'Empuje', optional: false, archived_at: null },
    { id: 'legs', name: 'Pierna', optional: false, archived_at: null },
    { id: 'gone', name: 'Vieja', optional: false, archived_at: '2027-01-01T00:00:00Z' },
  ],
  ent_session_items: [item('1', 'push', 'press'), item('2', 'legs', 'press'), item('3', 'gone', 'curl')],
});

async function setup(rest = createFakeRest(data())) {
  const fake = createFakeAuth(session);
  render(<App config={config} client={{ ...fake.client, ...rest.client }} />);
  await screen.findByRole('navigation');
  return { rest, user: userEvent.setup() };
}

const row = (name: string) => screen.queryByRole('button', { name: new RegExp(name) });
const dialog = () => screen.getByRole('dialog');
const field = () => within(dialog()).getByLabelText('Nombre');
const saveButton = () => within(dialog()).getByRole('button', { name: 'Guardar ejercicio' });
const pressed = (name: string) => within(dialog()).getByRole('button', { name, pressed: true });
const saves = (rest: ReturnType<typeof createFakeRest>) => rest.calls.filter((c) => c.name === 'ent_save_exercise');
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

async function openNew(user: ReturnType<typeof userEvent.setup>, name = '') {
  await user.click(screen.getByRole('button', { name: 'Crear ejercicio' }));
  if (name) await user.type(field(), name);
}

beforeEach(() => window.history.replaceState(null, '', '/rutina?ver=ejercicios'));
afterEach(() => vi.restoreAllMocks());

describe('the two views of Rutina', () => {
  it('opens on the week, and keeps the view in the address so that Back works', async () => {
    window.history.replaceState(null, '', '/rutina');
    const { user } = await setup();
    expect(screen.getByRole('link', { name: 'Semana' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: /^Lunes/ })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Ejercicios' }));
    expect(window.location.search).toBe('?ver=ejercicios');
    expect(row('Press de banca')).toBeInTheDocument();
    act(() => window.history.back());
    await waitFor(() => expect(row('Press de banca')).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Semana' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('the list', () => {
  it('shows name, muscle, equipment and which ones are yours', async () => {
    await setup();
    expect(row('Press de banca')).toHaveTextContent('Pecho · Barra');
    expect(row('Curl martillo')).toHaveTextContent('Bíceps · Mancuernas · creado por ti');
    expect(row('Remo antiguo')).not.toBeInTheDocument();
  });

  it('finds an exercise and says when there is none, offering to create it with that name', async () => {
    const { user } = await setup();
    const search = screen.getByRole('searchbox', { name: 'Buscar ejercicio' });
    await user.type(search, 'biceps');
    expect(row('Curl martillo')).toBeInTheDocument();
    expect(row('Press de banca')).not.toBeInTheDocument();
    await user.clear(search);
    await user.type(search, ' Sentadilla goblet ');
    expect(screen.getByText('No hay ninguno con ese nombre.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Crear «Sentadilla goblet»' }));
    expect(field()).toHaveValue('Sentadilla goblet');
  });

  it('takes no longer a search than a name can be', async () => {
    await setup();
    expect(screen.getByRole('searchbox', { name: 'Buscar ejercicio' })).toHaveAttribute('maxlength', '60');
  });
});

describe('creating', () => {
  it('creates an exercise with name, muscle and equipment', async () => {
    const { rest, user } = await setup();
    await openNew(user, '  Remo del faro ');
    // The rest stays out of the way.
    expect(within(dialog()).queryByLabelText('Nota')).not.toBeInTheDocument();
    await user.click(within(dialog()).getByRole('button', { name: 'Espalda' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Máquina o polea' }));
    const held = rest.hold('ent_load');
    await user.click(saveButton());
    await gone();
    // Shown before the data is read again.
    await waitFor(() => expect(row('Remo del faro')).toHaveTextContent('Espalda · Máquina o polea · creado por ti'));
    await act(async () => held.release());
    expect(row('Remo del faro')).toBeInTheDocument();
    expect(saves(rest)[0]!.args).toMatchObject({
      p_name: '  Remo del faro ',
      p_muscle: 'back',
      p_equipment: 'machine',
      p_measure: 'reps',
      p_per_side: false,
      p_is_basic: false,
      p_note: '',
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crear ejercicio' })).toHaveFocus());
  });

  it('saves what is under "Más opciones"', async () => {
    const { rest, user } = await setup();
    await openNew(user, 'Paseo del granjero');
    const more = within(dialog()).getByRole('button', { name: 'Más opciones' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    await user.click(within(dialog()).getByRole('button', { name: 'Metros' }));
    await user.click(within(dialog()).getByRole('checkbox', { name: 'Por lado' }));
    await user.click(within(dialog()).getByRole('checkbox', { name: 'Es un ejercicio básico' }));
    await user.type(within(dialog()).getByLabelText('Nota'), 'Espalda recta');
    await user.click(saveButton());
    await gone();
    expect(saves(rest)[0]!.args).toMatchObject({
      p_measure: 'meters',
      p_per_side: true,
      p_is_basic: true,
      p_note: 'Espalda recta',
    });
  });

  it('asks for a name', async () => {
    const { rest, user } = await setup();
    await openNew(user);
    await user.click(saveButton());
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('Escribe un nombre.');
    expect(field()).toHaveFocus();
    expect(saves(rest)).toEqual([]);
  });

  it('keeps the form as written when the name is taken', async () => {
    const { user } = await setup();
    await openNew(user, 'press DE banca ');
    await user.click(within(dialog()).getByRole('button', { name: 'Hombro' }));
    await user.click(saveButton());
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(TAKEN);
    expect(field()).toHaveValue('press DE banca ');
    expect(pressed('Hombro')).toBeInTheDocument();
  });

  it('sends the same id when saving again after a lost answer', async () => {
    const { rest, user } = await setup();
    await openNew(user, 'Remo del faro');
    rest.lose('ent_save_exercise');
    await user.click(saveButton());
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('No sabemos si se guardó.');
    await user.click(saveButton());
    await gone();
    const sent = saves(rest).map((call) => call.args.p_id);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
    expect(rest.tables.ent_exercises.filter((e) => e.name === 'Remo del faro')).toHaveLength(1);
  });

  it('does not save twice on a double tap', async () => {
    const { rest, user } = await setup();
    await openNew(user, 'Remo del faro');
    const held = rest.hold('ent_save_exercise');
    await user.dblClick(saveButton());
    expect(within(dialog()).getByRole('button', { name: 'Guardando' })).toBeDisabled();
    // Nothing closes it while it saves.
    expect(within(dialog()).getByRole('button', { name: 'Cerrar' })).toBeDisabled();
    await act(async () => held.release());
    await gone();
    expect(saves(rest)).toHaveLength(1);
  });

  it('keeps the form without a connection', async () => {
    const { rest, user } = await setup();
    await openNew(user, 'Remo del faro');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await user.click(saveButton());
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Necesitas conexión para guardar cambios.');
    expect(saves(rest)).toEqual([]);
    expect(field()).toHaveValue('Remo del faro');
  });
});

describe('editing and archiving', () => {
  it('edits one of the starting list under the same id', async () => {
    const { rest, user } = await setup();
    await user.click(row('Press de banca')!);
    expect(within(dialog()).getByRole('heading', { name: 'Press de banca' })).toBeInTheDocument();
    expect(pressed('Pecho')).toBeInTheDocument();
    await user.clear(field());
    await user.type(field(), 'Press plano');
    await user.click(saveButton());
    await gone();
    await waitFor(() => expect(row('Press plano')).not.toHaveTextContent('creado por ti'));
    expect(saves(rest)[0]!.args).toMatchObject({ p_id: 'press', p_is_basic: true });
  });

  it('says which sessions have the exercise when it cannot be archived', async () => {
    const { rest, user } = await setup();
    await user.click(row('Press de banca')!);
    await user.click(within(dialog()).getByRole('button', { name: 'Archivar ejercicio' }));
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('Está en Empuje y Pierna. Quítalo de ahí primero.');
    expect(rest.names()).not.toContain('ent_archive_exercise');
  });

  it('shows archived ones apart and restores them', async () => {
    const { rest, user } = await setup();
    // In an archived session only: it can go.
    await user.click(row('Curl martillo')!);
    await user.click(within(dialog()).getByRole('button', { name: 'Archivar ejercicio' }));
    await gone();
    await waitFor(() => expect(row('Curl martillo')).not.toBeInTheDocument());

    const archived = screen.getByRole('button', { name: 'Archivados (2)' });
    expect(archived).toHaveAttribute('aria-expanded', 'false');
    await user.click(archived);
    await user.click(screen.getByRole('button', { name: 'Recuperar Remo antiguo' }));
    await waitFor(() => expect(row('^Remo antiguo')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Archivados (1)' })).toBeInTheDocument();
    expect(rest.calls.filter((c) => c.name === 'ent_archive_exercise').map((c) => c.args)).toEqual([
      { p_id: 'curl', p_archived: true },
      { p_id: 'old', p_archived: false },
    ]);
  });

  it('says why one cannot be restored', async () => {
    const seed = data();
    seed.ent_exercises.push(exerciseRow('twin', 'remo ANTIGUO'));
    const { user } = await setup(createFakeRest(seed));
    await user.click(screen.getByRole('button', { name: 'Archivados (1)' }));
    await user.click(screen.getByRole('button', { name: 'Recuperar Remo antiguo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(TAKEN);
  });
});

describe('archiving never loses what is being written', () => {
  const HINT = 'Guarda o descarta los cambios antes de archivar o agregar.';
  const archiveButton = () => within(dialog()).getByRole('button', { name: 'Archivar ejercicio' });

  it('waits until there are no unsaved changes, and says why', async () => {
    const { user } = await setup();
    await user.click(row('Curl martillo')!);
    expect(archiveButton()).toBeEnabled();
    expect(within(dialog()).queryByText(HINT)).not.toBeInTheDocument();
    await user.type(field(), ' alto');
    expect(archiveButton()).toBeDisabled();
    expect(archiveButton()).toHaveAccessibleDescription(HINT);
    // Written back as it was, nothing would be lost.
    await user.clear(field());
    await user.type(field(), 'Curl martillo');
    expect(archiveButton()).toBeEnabled();
    await user.click(within(dialog()).getByRole('button', { name: 'Pecho' }));
    expect(archiveButton()).toBeDisabled();
  });

  it('cannot archive while it saves', async () => {
    const { rest, user } = await setup();
    await user.click(row('Curl martillo')!);
    const held = rest.hold('ent_save_exercise');
    await user.click(saveButton());
    expect(archiveButton()).toBeDisabled();
    await act(async () => held.release());
    await gone();
    expect(rest.names()).not.toContain('ent_archive_exercise');
  });

  it('cannot save or write while it archives', async () => {
    const { rest, user } = await setup();
    await user.click(row('Curl martillo')!);
    const held = rest.hold('ent_archive_exercise');
    await user.click(archiveButton());
    expect(saveButton()).toBeDisabled();
    expect(field()).toBeDisabled();
    await user.type(field(), ' alto{Enter}');
    await act(async () => held.release());
    await gone();
    expect(saves(rest)).toEqual([]);
  });
});

describe('a change made on another device while editing', () => {
  const CHANGED = 'Este ejercicio cambió mientras lo editabas. Ciérralo y ábrelo de nuevo.';
  const stored = (rest: ReturnType<typeof createFakeRest>) => rest.tables.ent_exercises.find((e) => e.id === 'curl')!;
  const readAgain = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));

  it('is not overwritten', async () => {
    const { rest, user } = await setup();
    await user.click(row('Curl martillo')!);
    await user.type(field(), ' alto');
    stored(rest).note = 'Desde el otro teléfono';
    await readAgain();
    await user.click(saveButton());
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(CHANGED);
    expect(saves(rest)).toEqual([]);
    expect(field()).toHaveValue('Curl martillo alto');
  });

  it.each([
    ['as it was sent', ''],
    ['with more written since', ' y lento'],
  ])('is not what a lost answer leaves: saving again works %s', async (_, more) => {
    const { rest, user } = await setup();
    await user.click(row('Curl martillo')!);
    await user.type(field(), ' alto ');
    rest.lose('ent_save_exercise');
    await user.click(saveButton());
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('No sabemos si se guardó.');
    if (more) await user.type(field(), more);
    await user.click(saveButton());
    await gone();
    expect(saves(rest)).toHaveLength(2);
    expect(stored(rest).name).toBe(`Curl martillo alto ${more}`.trim());
  });
});

describe('the measure of an exercise in a session', () => {
  const openMore = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.click(row(name)!);
    await user.click(within(dialog()).getByRole('button', { name: 'Más opciones' }));
  };
  const measure = (name: string) => within(dialog()).getByRole('button', { name });

  it('cannot change, and says which sessions to take it from', async () => {
    const { user } = await setup();
    await openMore(user, 'Press de banca');
    expect(measure('Segundos')).toBeDisabled();
    expect(measure('Repeticiones')).toBeDisabled();
    expect(
      within(dialog()).getByText('Está en Empuje y Pierna. Quítalo de ahí antes de cambiar la medida.'),
    ).toBeInTheDocument();
  });

  it('can change when only an archived session has it', async () => {
    const { user } = await setup();
    await openMore(user, 'Curl martillo');
    expect(measure('Segundos')).toBeEnabled();
    expect(within(dialog()).queryByText(/antes de cambiar la medida/)).not.toBeInTheDocument();
  });

  it('says why when the database refuses it', async () => {
    const { rest, user } = await setup();
    await openMore(user, 'Curl martillo');
    await user.click(measure('Segundos'));
    rest.fail('ent_save_exercise', { code: 'P0001', message: 'measure_in_use' });
    await user.click(saveButton());
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
      'Está en una sesión. Quítalo de ahí antes de cambiar la medida.',
    );
  });
});

describe('a form with changes', () => {
  const backdrop = () => act(async () => void fireEvent.click(dialog()));

  it.each(['new', 'edited'])('is not closed by touching outside: %s', async (kind) => {
    const { user } = await setup();
    if (kind === 'new') await openNew(user);
    else await user.click(row('Curl martillo')!);
    await user.type(field(), ' alto');
    await backdrop();
    expect(field()).toBeInTheDocument();
    await user.click(within(dialog()).getByRole('button', { name: 'Cerrar' }));
    await gone();
  });

  it('closes by touching outside while nothing was written', async () => {
    const { user } = await setup();
    await openNew(user);
    await backdrop();
    await gone();
  });

  it('takes no more writing while it saves', async () => {
    const { rest, user } = await setup();
    await openNew(user, 'Remo del faro');
    const held = rest.hold('ent_save_exercise');
    await user.click(saveButton());
    expect(field()).toBeDisabled();
    expect(within(dialog()).getByRole('button', { name: 'Espalda' })).toBeDisabled();
    await act(async () => held.release());
    await gone();
  });
});

describe('a measure that gets locked while the form is open', () => {
  it('returns to the saved one and keeps the rest', async () => {
    const { rest, user } = await setup();
    await user.click(row('Curl martillo')!);
    await user.click(within(dialog()).getByRole('button', { name: 'Más opciones' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Segundos' }));
    await user.type(within(dialog()).getByLabelText('Nota'), 'Lento');
    rest.tables.ent_session_items.push(item('9', 'push', 'curl'));
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(pressed('Repeticiones')).toBeDisabled());
    expect(within(dialog()).getByLabelText('Nota')).toHaveValue('Lento');
    await user.click(saveButton());
    await gone();
    expect(saves(rest)[0]!.args).toMatchObject({ p_measure: 'reps', p_note: 'Lento' });
  });
});
