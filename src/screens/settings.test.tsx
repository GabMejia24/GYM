import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest } from '@/test/fakeRest';

const config = { ok: true, url: 'https://example.supabase.co', key: 'test-key' } as const;
const NOT_SAVED = 'No se pudo guardar. Inténtalo de nuevo en un momento.';

const account = (rest_seconds = 90) => createFakeRest({ ent_settings: [{ unit: 'lb', rest_seconds }] });

async function setup(rest = account()) {
  const fake = createFakeAuth(session);
  const view = render(<App config={config} client={{ ...fake.client, ...rest.client }} />);
  await screen.findByRole('navigation');
  const user = userEvent.setup();
  const click = (name: string, scope = screen as Pick<typeof screen, 'getByRole'>) =>
    user.click(scope.getByRole('button', { name }));
  return { rest, fake, user, click, view };
}

/** The settings are saved by a function that replaces the whole row. */
const sent = (rest: ReturnType<typeof createFakeRest>) =>
  rest.calls.filter((call) => call.name === 'ent_save_settings').map((call) => call.args);
const kilos = () => screen.getByRole('button', { name: 'Kilos' });
const pounds = () => screen.getByRole('button', { name: 'Libras' });
const usual = () => within(screen.getByRole('group', { name: 'Descanso habitual' })).getByRole('status');
const leaving = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};
beforeEach(() => window.history.replaceState(null, '', '/ajustes'));
afterEach(() => vi.restoreAllMocks());

describe('unit', () => {
  it('changes to kilos and keeps it after reloading', async () => {
    const { rest, click, view } = await setup();
    expect(pounds()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Tus pesos anotados no cambian, solo cómo se muestran.')).toBeInTheDocument();
    await click('Kilos');
    expect(kilos()).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(rest.tables.ent_settings).toEqual([{ unit: 'kg', rest_seconds: 90 }]));
    view.unmount();
    await setup(rest);
    expect(kilos()).toHaveAttribute('aria-pressed', 'true');
    expect(pounds()).toHaveAttribute('aria-pressed', 'false');
  });

  it('goes back to the saved unit, with a message, when saving fails', async () => {
    const { rest, click } = await setup();
    const held = rest.hold('ent_save_settings');
    rest.fail('ent_save_settings');
    await click('Kilos');
    expect(kilos()).toHaveAttribute('aria-pressed', 'true');
    await act(async () => held.release());
    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_SAVED);
    expect(pounds()).toHaveAttribute('aria-pressed', 'true');
    // The next change that works takes the message with it.
    await click('Kilos');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not send what is already chosen', async () => {
    const { rest, click } = await setup();
    await click('Libras');
    expect(sent(rest)).toEqual([]);
  });
});

describe('usual rest', () => {
  it('changes the usual rest in steps of 15 seconds, from 0 to 600', async () => {
    const { rest, click } = await setup(account(580));
    await click('Más descanso');
    expect(usual()).toHaveTextContent('9:45');
    await click('Más descanso');
    expect(usual()).toHaveTextContent('10:00');
    const more = screen.getByRole('button', { name: 'Más descanso' });
    expect(more).toHaveAttribute('aria-disabled', 'true');
    await click('Más descanso');
    expect(usual()).toHaveTextContent('10:00');
    await waitFor(() => expect(rest.tables.ent_settings[0]!.rest_seconds).toBe(600));
    await click('Menos descanso');
    expect(usual()).toHaveTextContent('9:45');
  });

  it('stops at no rest', async () => {
    const { click } = await setup(account(15));
    await click('Menos descanso');
    expect(usual()).toHaveTextContent('Sin descanso');
    expect(screen.getByRole('button', { name: 'Menos descanso' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('saves the last of quick taps, one request at a time', async () => {
    const { rest, click } = await setup();
    const held = rest.hold('ent_save_settings');
    await click('Más descanso');
    await click('Más descanso');
    await click('Más descanso');
    await click('Kilos');
    expect(usual()).toHaveTextContent('2:15');
    expect(held.waiting()).toBe(1);
    await act(async () => held.release());
    await waitFor(() => expect(rest.tables.ent_settings).toEqual([{ unit: 'kg', rest_seconds: 135 }]));
    expect(sent(rest)).toEqual([
      { p_unit: 'lb', p_rest_seconds: 105 },
      { p_unit: 'kg', p_rest_seconds: 135 },
    ]);
  });
});

describe('leaving with settings still being saved', () => {
  it('keeps saving them, and shows them on coming back', async () => {
    const { rest, user, click } = await setup();
    const held = rest.hold('ent_save_settings');
    await click('Kilos');
    expect(leaving()).toBe(true);
    await user.click(screen.getByRole('link', { name: 'Hoy' }));
    await user.click(screen.getByRole('link', { name: 'Ajustes' }));
    expect(kilos()).toHaveAttribute('aria-pressed', 'true');
    await act(async () => held.release());
    await waitFor(() => expect(leaving()).toBe(false));
    expect(rest.tables.ent_settings[0]!.unit).toBe('kg');
  });

  it('says on another screen that they were not saved, until closed', async () => {
    const { rest, user, click } = await setup();
    const held = rest.hold('ent_save_settings');
    rest.fail('ent_save_settings');
    await click('Kilos');
    await user.click(screen.getByRole('link', { name: 'Rutina' }));
    await act(async () => held.release());
    expect(await screen.findByRole('alert')).toHaveTextContent('No se guardaron tus ajustes.');
    expect(screen.getByRole('link', { name: 'Ver ajustes' })).toHaveAttribute('href', '/ajustes');
    await click('Cerrar aviso');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('shows the saved values again when a save fails with a newer change waiting', async () => {
    const { rest, click } = await setup();
    const held = rest.hold('ent_save_settings');
    rest.fail('ent_save_settings');
    await click('Kilos');
    await click('Más descanso');
    await act(async () => held.release());
    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_SAVED);
    expect(pounds()).toHaveAttribute('aria-pressed', 'true');
    expect(usual()).toHaveTextContent('1:30');
    expect(sent(rest)).toHaveLength(1);
  });

  it('forgets on leaving Ajustes the message it showed there', async () => {
    const { rest, user, click } = await setup();
    rest.fail('ent_save_settings');
    await click('Kilos');
    await screen.findByRole('alert');
    await user.click(screen.getByRole('link', { name: 'Rutina' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    await user.click(screen.getByRole('link', { name: 'Hoy' }));
    await user.click(screen.getByRole('link', { name: 'Ajustes' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks before signing out', async () => {
    const { rest, fake, click } = await setup();
    const held = rest.hold('ent_save_settings');
    await click('Kilos');
    await click('Salir de la sesión');
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText('Se perderán los cambios sin guardar de tus ajustes.')).toBeInTheDocument();
    expect(fake.auth.signOut).not.toHaveBeenCalled();
    await click('Salir sin guardar', sheet);
    await waitFor(() => expect(fake.auth.signOut).toHaveBeenCalled());
    await act(async () => held.release());
  });
});

describe('leaving the account', () => {
  it('signs out', async () => {
    const { fake, click } = await setup();
    await click('Salir de la sesión');
    expect(await screen.findByLabelText('Correo')).toBeInTheDocument();
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
});
