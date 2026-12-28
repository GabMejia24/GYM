import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { errorMessage } from '@/gym/messages';
import { createFakeAuth, session, sessionFor } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';

const config = { ok: true, url: 'https://example.supabase.co', key: 'test-key' } as const;
const LOAD_FAILED = 'No se pudieron cargar tus datos.';
const REFRESH_FAILED = 'No se pudieron actualizar tus datos.';

function setup(rest = createFakeRest(), { strict = false } = {}) {
  const fake = createFakeAuth(session);
  const app = <App config={config} client={{ ...fake.client, ...rest.client }} />;
  render(strict ? <StrictMode>{app}</StrictMode> : app);
  return { ...fake, rest, user: userEvent.setup() };
}

const shown = (name: string) => screen.findByRole('button', { name: new RegExp(name) });
const becomeVisible = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));

beforeEach(() => window.history.replaceState(null, '', '/rutina?ver=ejercicios'));
afterEach(() => vi.restoreAllMocks());

describe('loading', () => {
  it('starts a new account and shows its exercises', async () => {
    const { rest } = setup();
    expect(screen.getByRole('status')).toHaveTextContent('Cargando');
    expect(await shown('Press de banca')).toBeInTheDocument();
    expect(await shown('Curl martillo')).toBeInTheDocument();
    expect(rest.names().filter((name) => name === 'ent_start')).toHaveLength(1);
  });

  it('does not start an account that has settings', async () => {
    const rest = createFakeRest({
      ent_settings: [{ unit: 'kg', rest_seconds: 60 }],
      ent_exercises: [exerciseRow('a', 'Remo')],
    });
    setup(rest);
    await shown('Remo');
    expect(rest.names()).not.toContain('ent_start');
  });

  it('sends no change until the first load has finished', async () => {
    const rest = createFakeRest();
    const held = rest.hold('ent_start');
    setup(rest);
    await vi.waitFor(() => expect(held.waiting()).toBe(1));
    // Nothing that could save anything is on screen.
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(rest.names().filter((name) => name.startsWith('ent_save'))).toEqual([]);
    await act(async () => held.release());
    expect(await shown('Press de banca')).toBeInTheDocument();
  });

  it('reads the account with one request, and two when it has to start it', async () => {
    const rest = createFakeRest();
    setup(rest);
    await shown('Press de banca');
    expect(rest.names()).toEqual(['ent_load', 'ent_start', 'ent_load']);
    await becomeVisible();
    expect(rest.names(3)).toEqual(['ent_load']);
  });

  it('rejects an account whose sessions name an exercise it did not get', async () => {
    const rest = createFakeRest({
      ent_settings: [{ unit: 'lb', rest_seconds: 90 }],
      ent_exercises: [exerciseRow('a', 'Remo')],
      ent_sessions: [{ id: 's', name: 'Tirón', optional: false, archived_at: null }],
      ent_session_items: [
        { id: '1', session_id: 's', exercise_id: 'gone', position: 1, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: null },
      ],
    });
    setup(rest);
    expect(await screen.findByRole('alert')).toHaveTextContent(LOAD_FAILED);
  });

  it('works when React mounts the effects twice', async () => {
    setup(createFakeRest(), { strict: true });
    expect(await shown('Press de banca')).toBeInTheDocument();
  });

  it('offers to try again when the first load fails', async () => {
    const rest = createFakeRest();
    rest.fail('ent_load');
    const { user } = setup(rest);
    expect(await screen.findByRole('alert')).toHaveTextContent(LOAD_FAILED);
    expect(screen.getByRole('button', { name: 'Salir de la sesión' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Volver a intentar' }));
    expect(await shown('Press de banca')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps what is on screen, with a notice, when a refresh fails', async () => {
    const { rest, user } = setup();
    await shown('Press de banca');
    rest.fail('ent_load');
    await becomeVisible();
    expect(await screen.findByRole('alert')).toHaveTextContent(REFRESH_FAILED);
    expect(await shown('Press de banca')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Actualizar' }));
    await vi.waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('drops the data of the previous account', async () => {
    const { rest, emit } = setup();
    await shown('Press de banca');
    rest.tables.ent_exercises.splice(0, Infinity, exerciseRow('b', 'Remo de la otra cuenta'));
    const held = rest.hold('ent_load');
    await act(async () => emit('SIGNED_IN', sessionFor('user-b')));
    expect(screen.queryByRole('button', { name: /Press de banca/ })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Cargando');
    await vi.waitFor(() => expect(held.waiting()).toBe(1));
    await act(async () => held.release());
    expect(await shown('Remo de la otra cuenta')).toBeInTheDocument();
  });
});

describe('error messages', () => {
  it.each([
    [{ code: '23505', message: 'duplicate key "ent_exercises_x"' }, 'Ya tienes un ejercicio con ese nombre.'],
    [{ code: '23505', message: 'duplicate key "ent_sessions_x"' }, 'Ya tienes una sesión con ese nombre.'],
    [{ code: 'P0001', message: 'missing_value' }, 'Falta algún dato. Revisa el formulario.'],
    [{ code: '23502', message: 'null value in column "name"' }, 'Falta algún dato. Revisa el formulario.'],
    [{ code: 'P0001', message: 'not_found' }, 'Eso ya no está. Revisa la pantalla e inténtalo otra vez.'],
    [{ code: 'P0001', message: 'exercise_in_use' }, 'Está en una sesión. Quítalo de ahí primero.'],
    [{ code: '42501', message: 'permission denied' }, 'No se pudo guardar. Inténtalo de nuevo en un momento.'],
    [{ code: '', message: 'TypeError: Failed to fetch' }, 'No sabemos si se guardó. Revisa la pantalla antes de repetirlo.'],
  ])('says it in Spanish for %o', (error, message) => {
    expect(errorMessage(error)).toBe(message);
  });
});
