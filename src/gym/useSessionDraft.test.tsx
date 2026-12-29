import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/auth/AuthProvider';
import { createSafeStorage, createSessionGuard } from '@/auth/sessionGuard';
import { GymProvider, useGym } from '@/gym/GymProvider';
import type { GymApi } from '@/gym/api';
import type { Session } from '@/gym/types';
import { createSessionDrafts, useSessionDraft } from '@/gym/useSessionDraft';
import { createFakeAuth, session as signedInSession } from '@/test/fakeAuth';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';

const data = () => ({
  ent_settings: [{ unit: 'lb', rest_seconds: 90 }],
  ent_exercises: [exerciseRow('press', 'Press de banca')],
  ent_sessions: [{ id: 'push', name: 'Empuje', optional: false, archived_at: null }],
  ent_session_items: [
    { id: '1', session_id: 'push', exercise_id: 'press', position: 1, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: null },
  ],
});

function Editor({ session }: { session: Session }) {
  const { draft, change, status, message, retry } = useSessionDraft(session);
  const item = draft.items[0]!;
  return (
    <>
      <output aria-label="series">{item.sets}</output>
      <p>{status}</p>
      <p>{message}</p>
      <button onClick={() => change({ ...draft, items: [{ ...item, sets: item.sets + 1 }] })}>más</button>
      <button onClick={retry}>reintentar</button>
    </>
  );
}

function Harness() {
  const { sessions, reload } = useGym();
  const [shown, setShown] = useState(true);
  return (
    <>
      <button onClick={() => setShown(!shown)}>cambiar de pantalla</button>
      <button onClick={() => void reload()}>leer</button>
      {shown && sessions.map((s) => <Editor key={s.id} session={s} />)}
    </>
  );
}

async function setup() {
  const rest = createFakeRest(data());
  const auth = createFakeAuth(signedInSession);
  render(
    <MemoryRouter>
      <AuthProvider client={auth.client} sessions={createSessionGuard(createSafeStorage(), 'entreno-test')}>
        <GymProvider userId="user-a" client={rest.client} signedIn={async () => true}>
          <Harness />
        </GymProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
  await screen.findByRole('button', { name: 'más' });
  const user = userEvent.setup();
  const click = (name: string) => user.click(screen.getByRole('button', { name }));
  return { rest, click };
}

const sets = () => screen.getByLabelText('series').textContent;
const sent = (rest: ReturnType<typeof createFakeRest>) =>
  rest.calls.filter((c) => c.name === 'ent_save_session').map((c) => (c.args.p_items as { sets: number }[])[0]!.sets);
const revisions = (rest: ReturnType<typeof createFakeRest>) =>
  rest.calls.filter((c) => c.name === 'ent_save_session').map((c) => c.args.p_revision);
const stored = (rest: ReturnType<typeof createFakeRest>) => rest.tables.ent_session_items[0]!;
const saved = () => screen.findByText('saved');

afterEach(() => vi.restoreAllMocks());

describe('useSessionDraft', () => {
  it('shows a change at once and sends only the last of many', async () => {
    const { rest, click } = await setup();
    const held = rest.hold('ent_save_session');
    for (let i = 0; i < 5; i++) await click('más');
    expect(sets()).toBe('8');
    expect(screen.getByText('saving')).toBeInTheDocument();
    await act(async () => held.release());
    await saved();
    expect(sent(rest)).toEqual([4, 8]);
    expect(stored(rest).sets).toBe(8);
    expect(sets()).toBe('8');
  });

  it('keeps the draft after a failure and sends it on retry', async () => {
    const { rest, click } = await setup();
    rest.fail('ent_save_session');
    await click('más');
    expect(await screen.findByText('failed')).toBeInTheDocument();
    expect(screen.getByText('No se pudo guardar. Inténtalo de nuevo en un momento.')).toBeInTheDocument();
    // Read again, the old version does not come back over the draft.
    await click('leer');
    expect(sets()).toBe('4');
    expect(sent(rest)).toEqual([4]);
    await click('reintentar');
    await saved();
    expect(stored(rest).sets).toBe(4);
  });

  it('finishes saving after leaving the screen', async () => {
    const { rest, click } = await setup();
    const held = rest.hold('ent_save_session');
    await click('más');
    await click('más');
    await click('cambiar de pantalla');
    await click('cambiar de pantalla');
    // Back while it saves: the draft, not the old data.
    expect(sets()).toBe('5');
    await click('cambiar de pantalla');
    await act(async () => held.release());
    await waitFor(() => expect(stored(rest).sets).toBe(5));
    await click('cambiar de pantalla');
    await saved();
    expect(sets()).toBe('5');
  });

  it('takes what another device saved only when nothing is pending', async () => {
    const { rest, click } = await setup();
    stored(rest).sets = 6;
    await click('leer');
    await waitFor(() => expect(sets()).toBe('6'));

    const held = rest.hold('ent_save_session');
    await click('más');
    stored(rest).sets = 2;
    await click('leer');
    expect(sets()).toBe('7');
    await act(async () => held.release());
    await saved();
    expect(sets()).toBe('7');
    expect(stored(rest).sets).toBe(7);
  });

  it('sends the revision it started from, and then the one each save returns', async () => {
    const { rest, click } = await setup();
    const held = rest.hold('ent_save_session');
    await click('más');
    await click('más');
    await act(async () => held.release());
    await saved();
    await click('más');
    await saved();
    expect(revisions(rest)).toEqual([1, 2, 3]);
  });

  it('tries once without a connection', async () => {
    const { rest, click } = await setup();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await click('más');
    expect(await screen.findByText('Necesitas conexión para guardar cambios.')).toBeInTheDocument();
    expect(sets()).toBe('4');
    expect(sent(rest)).toEqual([]);
  });
});

describe('a new draft', () => {
  const session = (revision: number): Session => ({ id: 's', revision, name: 'Empuje', optional: false, items: [] });

  function drafts() {
    const sent: number[] = [];
    const api = {
      saveSession: async (s: Session) => {
        sent.push(s.revision);
        return s.revision + 1;
      },
    } as unknown as GymApi;
    const made = createSessionDrafts(
      async (change) => {
        await change(api);
        return { ok: true };
      },
      () => {},
    );
    return { made, sent };
  }
  const sent_ = () => new Promise((resolve) => setTimeout(resolve));

  it('starts from the revision a save returned, on a screen not yet redrawn', async () => {
    const { made, sent } = drafts();
    made.change(session(1));
    await sent_();
    made.change({ ...session(1), optional: true });
    await sent_();
    expect(sent).toEqual([1, 2]);
  });

  it('starts from the highest revision read', async () => {
    const { made, sent } = drafts();
    made.settle([session(4)]);
    made.settle([session(3)]);
    made.change(session(2));
    await sent_();
    expect(sent).toEqual([4]);
  });
});
