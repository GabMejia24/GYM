import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { vi } from 'vitest';
import type { AuthClient } from '@/auth/AuthProvider';

type Listener = (event: AuthChangeEvent, session: Session | null) => void;

export const sessionFor = (id: string) => ({ access_token: 'test-token', user: { id } }) as Session;
export const session = sessionFor('user-a');

export function authError(name: string, code?: string, status?: number) {
  return { name, code, status, message: name };
}

/** In-memory stand-in for `supabase.auth`; it never touches the network. */
export function createFakeAuth(initial: Session | null = null) {
  const listeners = new Set<Listener>();
  let current = initial;
  const emit = (event: AuthChangeEvent, next: Session | null) => {
    current = next;
    listeners.forEach((listener) => listener(event, next));
  };

  const auth = {
    getSession: vi.fn(async () => ({ data: { session: current }, error: null as unknown })),
    admin: { signOut: vi.fn(async (_: string, __: string) => ({ data: null, error: null })) },
    initialize: vi.fn(async () => ({ error: null as unknown })),
    onAuthStateChange: vi.fn((listener: Listener) => {
      listeners.add(listener);
      queueMicrotask(() => listener('INITIAL_SESSION', initial));
      return { data: { subscription: { unsubscribe: () => void listeners.delete(listener) } } };
    }),
    signInWithPassword: vi.fn(async (_: unknown) => {
      emit('SIGNED_IN', session);
      return { data: { session }, error: null as unknown };
    }),
    signUp: vi.fn(async (_: unknown) => ({ data: { session: null as Session | null }, error: null as unknown })),
    signOut: vi.fn(async (_: unknown) => ({ error: null as unknown })),
    resetPasswordForEmail: vi.fn(async (_: string, __: unknown) => ({ data: {}, error: null as unknown })),
  };

  const updatePassword = vi.fn(async (_: Session, __: string) => ({ error: null as unknown }));

  const client = { auth: auth as unknown as AuthClient, updatePassword };
  return { auth, emit, updatePassword, client };
}
