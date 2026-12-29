import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { NEEDS_CONNECTION } from '@/gym/messages';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { createFakeRest } from '@/test/fakeRest';
import { setOnline } from '@/test/phone';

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

describe('bar and discs', () => {
  const bar = () => screen.getByRole<HTMLInputElement>('textbox', { name: /Peso de la barra/ });
  const discs = () =>
    within(screen.getByRole('list', { name: /Discos/ }))
      .queryAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));
  const plates = (rest: ReturnType<typeof createFakeRest>) =>
    rest.calls.filter((call) => call.name === 'ent_save_plates').map((call) => call.args);
  const field = () => screen.getByRole('textbox', { name: /Disco nuevo/ });
  const names = (unit: string, ...sizes: string[]) => sizes.map((size) => `Quitar disco de ${size} ${unit}`);

  it('shows those of the unit chosen', async () => {
    const { click } = await setup();
    expect(bar()).toHaveValue('45');
    expect(discs()).toEqual(names('lb', '45', '35', '25', '10', '5', '2.5'));
    await click('Kilos');
    expect(bar()).toHaveValue('20');
    expect(discs()).toEqual(names('kg', '25', '20', '15', '10', '5', '2.5', '1.25'));
  });

  it('keeps for each unit its own', async () => {
    const { rest, user, click, view } = await setup();
    await click('Menos barra');
    await click('Quitar disco de 35 lb');
    expect(screen.getByRole('heading', { name: 'Discos' })).toHaveFocus();
    await click('Kilos');
    await click('Más barra');
    await user.type(field(), '0,5');
    await click('Añadir disco');
    expect(field()).toHaveValue('');
    await waitFor(() =>
      expect(rest.tables.ent_settings).toEqual([
        {
          unit: 'kg',
          rest_seconds: 90,
          bar_lb: 40,
          plates_lb: [45, 25, 10, 5, 2.5],
          bar_kg: 22.5,
          plates_kg: [25, 20, 15, 10, 5, 2.5, 1.25, 0.5],
        },
      ]),
    );
    view.unmount();
    await setup(rest);
    expect(bar()).toHaveValue('22.5');
    await click('Libras');
    expect(bar()).toHaveValue('40');
    expect(discs()).toEqual(names('lb', '45', '25', '10', '5', '2.5'));
  });

  it('saves the last of quick changes, and only the unit that changed', async () => {
    const { rest, click } = await setup();
    const held = rest.hold('ent_save_plates');
    await click('Menos barra');
    await click('Menos barra');
    await click('Menos barra');
    expect(bar()).toHaveValue('30');
    expect(leaving()).toBe(true);
    await act(async () => held.release());
    await waitFor(() => expect(rest.tables.ent_settings[0]!.bar_lb).toBe(30));
    await waitFor(() => expect(leaving()).toBe(false));
    expect(plates(rest).map((args) => [args.p_unit, args.p_bar])).toEqual([
      ['lb', 40],
      ['lb', 30],
    ]);
    expect(sent(rest)).toEqual([]);
  });

  it.each([
    ['', 'Escribe cuánto pesa el disco.'],
    ['0', 'Escribe cuánto pesa el disco.'],
    ['abc', 'Escribe cuánto pesa el disco.'],
    ['45', 'Ese disco ya está.'],
  ])('does not add "%s"', async (text, message) => {
    const { rest, user, click } = await setup();
    if (text) await user.type(field(), text);
    await click('Añadir disco');
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(field()).toHaveFocus();
    expect(plates(rest)).toEqual([]);
  });

  it('stops at 12 discs and says so', async () => {
    const full = createFakeRest({
      ent_settings: [{ unit: 'lb', rest_seconds: 90, plates_lb: Array.from({ length: 12 }, (_, i) => i + 1) }],
    });
    const { rest, user, click } = await setup(full);
    await user.type(field(), '45');
    await click('Añadir disco');
    expect(screen.getByRole('alert')).toHaveTextContent('Caben hasta 12 discos distintos.');
    expect(plates(rest)).toEqual([]);
  });

  it('needs a connection, and shows the saved ones again', async () => {
    const { rest, click } = await setup();
    await setOnline(rest, false);
    await click('Menos barra');
    expect(await screen.findByRole('alert')).toHaveTextContent(NEEDS_CONNECTION);
    expect(bar()).toHaveValue('45');
    expect(plates(rest)).toEqual([]);
  });
});

describe('typing the weight of the bar', () => {
  const bar = () => screen.getByRole<HTMLInputElement>('textbox', { name: /Peso de la barra/ });
  const saves = (rest: ReturnType<typeof createFakeRest>) =>
    rest.calls.filter((call) => call.name === 'ent_save_plates').map((call) => call.args.p_bar);

  async function write(user: ReturnType<typeof userEvent.setup>, text: string) {
    await user.clear(bar());
    if (text) await user.type(bar(), text);
  }

  it.each([
    ['33', 33, '33'],
    ['20,5', 20.5, '20.5'],
    ['20.5', 20.5, '20.5'],
    ['0', 0, '0'],
  ])('saves "%s" once, on leaving the field', async (text, value, after) => {
    const { rest, user } = await setup();
    await write(user, text);
    expect(saves(rest)).toEqual([]);
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    await waitFor(() => expect(saves(rest)).toEqual([value]));
    expect(bar()).toHaveValue(after);
  });

  it('saves it on Enter', async () => {
    const { rest, user } = await setup();
    await write(user, '33{Enter}');
    await waitFor(() => expect(saves(rest)).toEqual([33]));
  });

  it('sends nothing when it is left as it was', async () => {
    const { rest, user } = await setup();
    await write(user, '45{Enter}');
    await user.click(screen.getByRole('button', { name: 'Libras' }));
    expect(saves(rest)).toEqual([]);
  });

  it.each(['', '2001', 'abc'])('keeps the saved bar for "%s" and says why', async (text) => {
    const { rest, user } = await setup();
    await write(user, text);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe cuánto pesa la barra, de 0 a 2,000.');
    expect(bar()).toHaveAttribute('aria-invalid', 'true');
    expect(saves(rest)).toEqual([]);
    expect(rest.tables.ent_settings[0]!.bar_lb ?? 45).toBe(45);
  });

  it('steps from what is typed, ending in one value', async () => {
    const { rest, user, click } = await setup();
    await write(user, '33');
    await click('Más barra');
    expect(bar()).toHaveValue('35');
    await waitFor(() => expect(rest.tables.ent_settings[0]!.bar_lb).toBe(35));
    expect(saves(rest)).toEqual([35]);
  });

  it('keeps what was half typed with the unit it was typed for', async () => {
    const { rest, user, click } = await setup();
    await write(user, '33');
    await click('Kilos');
    expect(bar()).toHaveValue('20');
    await waitFor(() => expect(rest.tables.ent_settings[0]).toMatchObject({ unit: 'kg', bar_lb: 33 }));
    expect(rest.tables.ent_settings[0]!.bar_kg ?? 20).toBe(20);
  });

  it('shows the saved bar again when it could not be saved', async () => {
    const { rest, user } = await setup();
    await setOnline(rest, false);
    await write(user, '33{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(NEEDS_CONNECTION);
    expect(bar()).toHaveValue('45');
  });
});

describe('settings shown from the copy of the phone', () => {
  it('leaves the bar and discs alone until they have been read', async () => {
    const first = await setup();
    first.view.unmount();
    // Changed on another device since.
    Object.assign(first.rest.tables.ent_settings[0]!, { plates_lb: [45, 25] });
    const held = first.rest.hold('ent_load');
    const { rest } = await setup(first.rest);
    const bar = () => screen.getByRole('textbox', { name: /Peso de la barra/ });
    expect(bar()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Menos barra' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Quitar disco de 35 lb' })).toBeDisabled();
    await act(async () => held.release());
    await waitFor(() => expect(bar()).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Quitar disco de 35 lb' })).not.toBeInTheDocument();
    expect(rest.names()).not.toContain('ent_save_plates');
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

describe('a bar weight typed when the screen goes without leaving the field', () => {
  const bar = () => screen.getByRole<HTMLInputElement>('textbox', { name: /Peso de la barra/ });

  async function typed(text: string) {
    const all = await setup();
    await all.user.clear(bar());
    await all.user.type(bar(), text);
    return all;
  }

  const gone = (path: string) =>
    act(async () => {
      window.history.pushState(null, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

  it('is saved', async () => {
    const { rest } = await typed('33');
    await gone('/rutina');
    await waitFor(() => expect(rest.tables.ent_settings[0]!.bar_lb).toBe(33));
  });

  it('is not saved when it is not a weight', async () => {
    const { rest } = await typed('2001');
    await gone('/rutina');
    expect(rest.names()).not.toContain('ent_save_plates');
  });

  it('keeps the unit chosen meanwhile', async () => {
    const { rest } = await typed('33');
    // As a tap that does not move the focus, such as on some phones.
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Kilos' })));
    await waitFor(() => expect(rest.tables.ent_settings[0]).toMatchObject({ unit: 'kg', bar_lb: 33 }));
    expect(screen.getByRole('button', { name: 'Kilos' })).toHaveAttribute('aria-pressed', 'true');
    expect(bar()).toHaveValue('20');
  });
});
