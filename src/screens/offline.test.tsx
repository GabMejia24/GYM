import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { loadData } from '@/offline/dataCache';
import { createOutbox } from '@/offline/outbox';
import { emptyDevice, refuseToSave, workout } from '@/offline/testData';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';
import { comeBack, setOnline } from '@/test/phone';

const config = { ok: true, url: 'https://example.supabase.co', key: 'test-key' } as const;
const FIRST_TIME = 'Sin conexión. La primera vez necesitas conexión para cargar tus datos.';
const REFRESH_FAILED = 'No se pudieron actualizar tus datos.';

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

function open(rest: ReturnType<typeof createFakeRest>) {
  const fake = createFakeAuth(session);
  render(<App config={config} client={{ ...fake.client, ...rest.client }} />);
  return { fake, user: userEvent.setup() };
}

/** Used once, so there is a copy on the phone, and closed. */
async function used() {
  const rest = account();
  open(rest);
  await screen.findByRole('navigation');
  cleanup();
  return rest;
}

const today = () => screen.findByRole('heading', { level: 2, name: 'Empuje' });
const rename = (rest: ReturnType<typeof createFakeRest>, name: string) => (rest.tables.ent_sessions[0]!.name = name);

beforeEach(() => {
  emptyDevice();
  window.history.replaceState(null, '', '/');
});
afterEach(() => vi.restoreAllMocks());

describe('opening', () => {
  it('shows today from the copy without a connection, with no error', async () => {
    const rest = await used();
    await setOnline(rest, false);
    open(rest);
    expect(await today()).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the copy the same when the device believes it is online', async () => {
    const rest = await used();
    rest.network(false);
    open(rest);
    expect(await today()).toBeInTheDocument();
    await act(async () => {});
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says the first time needs a connection', async () => {
    const rest = account();
    await setOnline(rest, false);
    open(rest);
    expect(await screen.findByRole('alert')).toHaveTextContent(FIRST_TIME);
    await setOnline(rest, true);
    expect(await today()).toBeInTheDocument();
  });

  it('shows the copy before the server answers, and then what it says', async () => {
    const rest = await used();
    rename(rest, 'Empuje fuerte');
    const held = rest.hold('ent_load');
    open(rest);
    expect(await today()).toBeInTheDocument();
    await vi.waitFor(() => expect(held.waiting()).toBe(1));
    await act(async () => held.release());
    expect(await screen.findByRole('heading', { level: 2, name: 'Empuje fuerte' })).toBeInTheDocument();
  });

  it('warns that the copy may be old when the server answers with an error', async () => {
    const rest = await used();
    rest.fail('ent_load');
    open(rest);
    expect(await screen.findByRole('alert')).toHaveTextContent(REFRESH_FAILED);
    expect(await today()).toBeInTheDocument();
  });

  it('reads again when the connection returns', async () => {
    const rest = await used();
    await setOnline(rest, false);
    open(rest);
    await today();
    rename(rest, 'Empuje fuerte');
    await setOnline(rest, true);
    expect(await screen.findByRole('heading', { level: 2, name: 'Empuje fuerte' })).toBeInTheDocument();
  });

  it('copies each good reading', async () => {
    const rest = await used();
    rename(rest, 'Empuje fuerte');
    open(rest);
    await screen.findByRole('heading', { level: 2, name: 'Empuje fuerte' });
    expect(loadData('user-a')!.data.sessions[0]!.name).toBe('Empuje fuerte');
  });
});

describe('the routine without a connection', () => {
  it('says a change needs one, keeps what was typed and copies none of it', async () => {
    const rest = await used();
    window.history.replaceState(null, '', '/rutina/push');
    await setOnline(rest, false);
    const { user } = open(rest);
    await user.click(await screen.findByRole('button', { name: 'Cambiar nombre' }));
    const sheet = within(screen.getByRole('dialog'));
    await user.clear(sheet.getByRole('textbox'));
    await user.type(sheet.getByRole('textbox'), 'Empuje nuevo');
    await user.click(sheet.getByRole('button', { name: 'Guardar nombre' }));
    expect(await screen.findByText('Necesitas conexión para guardar cambios.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Empuje nuevo');
    expect(loadData('user-a')!.data.sessions[0]!.name).toBe('Empuje');
  });
});

describe('signing out with something unsent', () => {
  const unsent = () => {
    const outbox = createOutbox('user-a', () => {});
    outbox.put(workout('w1'));
    outbox.put(workout('w2'));
    return outbox;
  };

  async function settings() {
    const rest = account();
    rest.fail('ent_save_workout', { code: 'XX000', message: 'boom' });
    window.history.replaceState(null, '', '/ajustes');
    const opened = open(rest);
    await screen.findByRole('navigation');
    return { rest, ...opened };
  }

  it('says how much is left and leaves it on the phone, without the copy', async () => {
    const { rest, fake, user } = await settings();
    await setOnline(rest, false);
    const outbox = unsent();
    await user.click(screen.getByRole('button', { name: 'Salir de la sesión' }));
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText(/Quedan 2 registros sin enviar/)).toBeInTheDocument();
    expect(fake.auth.signOut).not.toHaveBeenCalled();
    await user.click(sheet.getByRole('button', { name: 'Salir' }));
    expect(await screen.findByLabelText('Correo')).toBeInTheDocument();
    expect(loadData('user-a')).toBeNull();
    expect(outbox.list()).toHaveLength(2);
  });

  it('does not promise to keep what the phone could not save', async () => {
    const { rest, user } = await settings();
    await setOnline(rest, false);
    createOutbox('user-a', () => {}).put(workout('w1'));
    refuseToSave();
    createOutbox('user-a', () => {}).put(workout('w2'));
    await user.click(screen.getByRole('button', { name: 'Salir de la sesión' }));
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText(/Quedan 2 registros sin enviar/)).toHaveTextContent(
      'El teléfono no pudo guardar 1: se pierde si cierras la app antes de enviarlo.',
    );
    expect(sheet.queryByText(/Se guardan en este teléfono/)).not.toBeInTheDocument();
  });

  it('removes the copy only once the account is off the screen', async () => {
    const { user } = await settings();
    let signInShown: boolean | undefined;
    const remove = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key) {
      if (key === 'entreno:data:user-a') signInShown = !!screen.queryByLabelText('Correo');
      remove.call(this, key);
    });
    await user.click(screen.getByRole('button', { name: 'Salir de la sesión' }));
    await vi.waitFor(() => expect(signInShown).toBeDefined());
    // By then nothing of the account is left to write it back.
    expect(signInShown).toBe(true);
  });

  it('asks from the screen of a failed first load too', async () => {
    const rest = account();
    await setOnline(rest, false);
    unsent();
    const { fake, user } = open(rest);
    await user.click(await screen.findByRole('button', { name: 'Salir de la sesión' }));
    expect(within(screen.getByRole('dialog')).getByText(/Quedan 2 registros sin enviar/)).toBeInTheDocument();
    expect(fake.auth.signOut).not.toHaveBeenCalled();
  });

  it('does not copy the data again with a reading that arrives after leaving', async () => {
    const { rest, user } = await settings();
    const held = rest.hold('ent_load');
    await comeBack();
    await vi.waitFor(() => expect(held.waiting()).toBe(1));
    await user.click(screen.getByRole('button', { name: 'Salir de la sesión' }));
    await screen.findByLabelText('Correo');
    await act(async () => held.release());
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(loadData('user-a')).toBeNull();
  });

  it('removes the copy when nothing is left, without asking', async () => {
    const { user } = await settings();
    await comeBack();
    expect(loadData('user-a')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Salir de la sesión' }));
    expect(await screen.findByLabelText('Correo')).toBeInTheDocument();
    expect(loadData('user-a')).toBeNull();
  });
});
