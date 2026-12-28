import { createClient, type Session, type SupportedStorage } from '@supabase/supabase-js';
import { authStorageKey } from '@/auth/storageKey';
import { withTimeLimit } from '@/lib/timeLimit';

type Options = { storage?: SupportedStorage; fetch?: typeof fetch };

export function createSupabaseClient(url: string, key: string, { storage, fetch }: Options = {}) {
  const storageKey = authStorageKey(url);
  // Nothing waits forever for the server. Without one given, the global fetch of the moment.
  const limited = withTimeLimit(fetch ?? ((input, init) => globalThis.fetch(input, init)));
  const client = createClient(url, key, {
    // Implicit flow lets a recovery link open on a different device than the one that asked for it.
    auth: { flowType: 'implicit', storageKey, storage },
    global: { fetch: limited },
  });

  /**
   * Changes the password of exactly this session's account. The shared client acts on whatever
   * is stored, which another tab can replace at any moment, so a private one is used.
   */
  async function updatePassword(session: Session, password: string): Promise<{ error: unknown }> {
    const isolated = createClient(url, key, {
      auth: {
        storageKey: `${storageKey}:recovery`,
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: { fetch: limited },
    });
    const { error } = await isolated.auth.setSession(session);
    if (error) return { error };
    return isolated.auth.updateUser({ password });
  }

  return Object.assign(client, { updatePassword });
}
