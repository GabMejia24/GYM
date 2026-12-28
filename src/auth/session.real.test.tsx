import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { consumeAuthLink } from '@/auth/authLink';
import { createSessionGuard } from '@/auth/sessionGuard';
import { authStorageKey } from '@/auth/storageKey';
import { createSupabaseClient } from '@/lib/supabase';
import { createFakeRest } from '@/test/fakeRest';

// These tests run the real Supabase client against an in-memory storage and a fake server.

const URL_ = 'http://localhost:54321';
const STORAGE_KEY = authStorageKey(URL_);
const config = { ok: true, url: URL_, key: 'test-key' } as const;
const user = (name: string) => ({ id: `user-${name}`, email: `${name}@example.test`, aud: 'authenticated' });
const base64url = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '_');
// Shaped like a real token, which the client decodes. The signature is not checked here.
const jwt = (name: string) =>
  `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: `user-${name}`, session_id: name, exp: 4102444800 })}.c2ln`;
const session = (name: string, secondsLeft = 3600) => ({
  access_token: jwt(name),
  refresh_token: `test-refresh-${name}`,
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + secondsLeft,
  user: user(name),
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

function fakeServer() {
  const calls: string[] = [];
  const data = createFakeRest();
  const refreshes: ((response: Response) => void)[] = [];
  const passwordChanges: (string | null)[] = [];
  const server: {
    calls: string[];
    refreshes: typeof refreshes;
    passwordChanges: typeof passwordChanges;
    userStatus: number;
    fetch: typeof fetch;
  } = {
    passwordChanges,
    calls,
    refreshes,
    userStatus: 200,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const address = String(input);
      calls.push(`${init?.method ?? 'GET'} ${address}`);
      if (address.includes('/rest/v1/')) return data.fetch(input, init);
      if (address.includes('grant_type=refresh_token')) {
        // Stays unanswered until a test releases it.
        return new Promise<Response>((resolve) => refreshes.push(resolve));
      }
      if (address.includes('grant_type=password')) return json(session('b'));
      if (address.includes('/logout')) return new Response(null, { status: 204 });
      if (address.includes('/user') && init?.method === 'PUT') {
        passwordChanges.push(new Headers(init.headers).get('Authorization'));
        return json(user('b'));
      }
      if (address.includes('/user')) {
        return server.userStatus === 200
          ? json(user('b'))
          : json({ code: 'bad_jwt', msg: 'expired' }, server.userStatus);
      }
      return json({}, 404);
    }) as typeof fetch,
  };
  return server;
}

const clients: ReturnType<typeof createSupabaseClient>[] = [];

/** Starts the app the way main.tsx does. */
function open(storage: ReturnType<typeof memoryStorage>, server = fakeServer()) {
  const link = consumeAuthLink(window);
  const sessions = createSessionGuard(storage, STORAGE_KEY);
  sessions.finishInterruptedSignOut();
  const client = createSupabaseClient(URL_, 'test-key', { storage, fetch: server.fetch });
  clients.push(client);
  const view = render(<App config={config} client={client} link={link} sessions={sessions} />);
  return { client, server, view };
}

const stored = (storage: ReturnType<typeof memoryStorage>) => {
  const value = storage.getItem(STORAGE_KEY);
  return value ? (JSON.parse(value) as ReturnType<typeof session>) : null;
};
const seed = (storage: ReturnType<typeof memoryStorage>, value: unknown) =>
  storage.setItem(STORAGE_KEY, JSON.stringify(value));
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  // A closed app cannot hear the reopened one.
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.auth.stopAutoRefresh()));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Signed in as A, whose token then expires while the refresh call hangs. */
async function signedInWithHungRefresh() {
  const storage = memoryStorage();
  seed(storage, session('a'));
  const app = open(storage);
  await screen.findByRole('navigation');
  seed(storage, session('a', -60));
  void app.client.auth.getSession();
  await waitFor(() => expect(app.server.refreshes).toHaveLength(1));
  const events = userEvent.setup();
  await events.click(screen.getByRole('link', { name: 'Ajustes' }));
  await events.click(screen.getByRole('button', { name: 'Salir de la sesión' }));
  await screen.findByLabelText('Correo');
  return { storage, events, ...app };
}

describe('sign out while the refresh hangs', () => {
  it('removes the stored session at once', async () => {
    const { storage } = await signedInWithHungRefresh();
    expect(stored(storage)).toBeNull();
  });

  it('stays signed out when the app is closed and opened again', async () => {
    const { storage, view } = await signedInWithHungRefresh();
    view.unmount();
    open(storage);
    expect(await screen.findByLabelText('Correo')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('is not undone when the refresh answers late', async () => {
    const { storage, server } = await signedInWithHungRefresh();
    server.refreshes[0]!(json(session('a')));
    await settle();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(stored(storage)).toBeNull();
  });

  it('does not wipe a new sign in', async () => {
    const { storage, server, events } = await signedInWithHungRefresh();
    await events.type(screen.getByLabelText('Correo'), 'b@example.test');
    await events.type(screen.getByLabelText('Contraseña'), 'test-password-1');
    await events.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByRole('navigation');
    server.refreshes[0]!(json(session('a')));
    await settle();
    expect(screen.getByRole('navigation')).toBeInTheDocument();
    expect(stored(storage)?.user.id).toBe('user-b');
  });
});

describe('recovery links', () => {
  const heading = { name: 'Elige una contraseña nueva' };
  const tokens = `access_token=${jwt('b')}&refresh_token=test-refresh-b&expires_in=3600&token_type=bearer`;

  it('ignores type=recovery without a token and keeps the open session', async () => {
    const storage = memoryStorage();
    seed(storage, session('a'));
    window.history.replaceState(null, '', '/#type=recovery');
    open(storage);
    await screen.findByRole('navigation');
    expect(screen.getByRole('alert')).toHaveTextContent('El enlace no es válido o ya venció.');
    expect(screen.queryByRole('heading', heading)).not.toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(stored(storage)?.user.id).toBe('user-a');
  });

  it('opens the new password screen for a valid link', async () => {
    window.history.replaceState(null, '', `/#${tokens}&type=recovery`);
    const storage = memoryStorage();
    open(storage);
    expect(await screen.findByRole('heading', heading)).toBeInTheDocument();
    await settle();
    expect(screen.getByRole('heading', heading)).toBeInTheDocument();
  });

  it('changes the recovered account even if another tab takes the storage mid-way', async () => {
    window.history.replaceState(null, '', `/#${tokens}&type=recovery`);
    const storage = memoryStorage();
    const { client, server } = open(storage);
    await screen.findByRole('heading', heading);
    const getSession = client.auth.getSession.bind(client.auth);
    vi.spyOn(client.auth, 'getSession').mockImplementationOnce(async () => {
      const checked = await getSession();
      seed(storage, session('a'));
      return checked;
    });
    const events = userEvent.setup();
    await events.type(screen.getByLabelText('Contraseña nueva'), 'test-password-2');
    await events.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    // The screens are B's while A's session is the stored one, so nothing of A's is read for them.
    await screen.findByText('No se pudieron cargar tus datos.');
    expect(server.calls.filter((call) => call.includes('/rest/v1/'))).toEqual([]);
    expect(server.passwordChanges).toEqual([`Bearer ${jwt('b')}`]);
    expect(stored(storage)?.user.id).toBe('user-a');
  });

  it('reads the link under a subpath', async () => {
    vi.stubEnv('BASE_URL', '/GYM/');
    window.history.replaceState(null, '', `/GYM/#${tokens}&type=recovery`);
    open(memoryStorage());
    expect(await screen.findByRole('heading', heading)).toBeInTheDocument();
    expect(window.location.pathname).toBe('/GYM/');
    vi.unstubAllEnvs();
  });

  it('cleans a failed link without leaving the subpath', async () => {
    vi.stubEnv('BASE_URL', '/GYM/');
    window.history.replaceState(null, '', '/GYM/#error=access_denied&error_code=otp_expired');
    open(memoryStorage());
    expect(await screen.findByRole('alert')).toHaveTextContent('El enlace no es válido o ya venció.');
    expect(window.location.pathname + window.location.hash).toBe('/GYM/');
    vi.unstubAllEnvs();
  });

  it('keeps the open session when the server rejects the link token', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    window.history.replaceState(null, '', `/#${tokens}&type=recovery`);
    const storage = memoryStorage();
    seed(storage, session('a'));
    const server = fakeServer();
    server.userStatus = 403;
    open(storage, server);
    await screen.findByRole('navigation');
    expect(screen.getByRole('alert')).toHaveTextContent('El enlace no es válido o ya venció.');
    expect(stored(storage)?.user.id).toBe('user-a');
  });
});

describe('an interrupted sign out', () => {
  it('is finished on the next start', async () => {
    const storage = memoryStorage();
    seed(storage, session('a'));
    createSessionGuard(storage, STORAGE_KEY).beginSignOut();
    seed(storage, session('a'));
    open(storage);
    expect(await screen.findByLabelText('Correo')).toBeInTheDocument();
    expect([...storage.items.keys()]).toEqual([]);
  });
});

describe('two tabs sharing storage', () => {
  it('keeps the newer sign in of another tab when an interrupted sign out is finished', async () => {
    const storage = memoryStorage();
    const server = fakeServer();
    seed(storage, session('a'));
    const first = createSupabaseClient(URL_, 'test-key', { storage, fetch: server.fetch });
    const second = createSupabaseClient(URL_, 'test-key', { storage, fetch: server.fetch });
    clients.push(first, second);
    await first.auth.initialize();

    // The first tab closes right after starting to sign out, and the second signs in.
    createSessionGuard(storage, STORAGE_KEY).beginSignOut();
    await second.auth.signInWithPassword({ email: 'b@example.test', password: 'test-password-1' });

    open(storage);
    expect(await screen.findByRole('navigation')).toBeInTheDocument();
    expect(stored(storage)?.user.id).toBe('user-b');
  });

  it('shows the newer sign in of another tab while the old sign out is unfinished', async () => {
    const storage = memoryStorage();
    seed(storage, session('a'));
    const sessions = createSessionGuard(storage, STORAGE_KEY);
    sessions.beginSignOut();
    expect(sessions.isSignedOut(session('a'))).toBe(true);
    expect(sessions.isSignedOut(session('b'))).toBe(false);
  });
});
