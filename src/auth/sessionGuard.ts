/**
 * localStorage that never throws. A value that cannot be written or removed
 * is kept in memory (null meaning removed) and wins over what is on disk.
 */
export function createSafeStorage(open: () => Storage = () => window.localStorage) {
  const memory = new Map<string, string | null>();

  return {
    getItem(key: string): string | null {
      if (memory.has(key)) return memory.get(key) ?? null;
      try {
        return open().getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key: string, value: string) {
      try {
        open().setItem(key, value);
        memory.delete(key);
      } catch {
        memory.set(key, value);
      }
    },
    removeItem(key: string) {
      try {
        open().removeItem(key);
        memory.delete(key);
      } catch {
        memory.set(key, null);
      }
    },
  };
}

export type SafeStorage = ReturnType<typeof createSafeStorage>;

type Tokens = { access_token?: string; refresh_token?: string; expires_at?: number; user?: { id?: string } };

/** The client's own margin: from here on it refreshes before using a token. */
const EXPIRY_MARGIN_MS = 90_000;

/** A short, one-way fingerprint (FNV-1a), for when the token names no session. */
function hash(text: string): string {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  return (value >>> 0).toString(16);
}

/** Identifies a session without keeping its tokens. The claim survives token refreshes. */
function identify(session: Tokens): string {
  try {
    const payload = session.access_token!.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/');
    const claim: unknown = JSON.parse(atob(payload)).session_id;
    if (typeof claim === 'string' && claim) return `session:${claim}`;
  } catch {
    // Not a readable JWT.
  }
  return `refresh:${hash(session.refresh_token ?? session.access_token ?? '')}`;
}

/**
 * Signs this device out without depending on the network. The client only removes
 * its session after a pending token refresh answers, and it would then remove whatever
 * is stored, including a newer sign in. Removing it here first leaves nothing to wait for.
 *
 * The marker names the session that was signed out, so another tab's newer one is left alone.
 */
export function createSessionGuard(storage: SafeStorage, storageKey: string) {
  const marker = `${storageKey}-signing-out`;
  const removeSession = () => {
    storage.removeItem(storageKey);
    storage.removeItem(`${storageKey}-user`);
  };
  const stored = (): Tokens | null => {
    try {
      return JSON.parse(storage.getItem(storageKey) ?? 'null') as Tokens | null;
    } catch {
      return null;
    }
  };
  const isSignedOut = (session: Tokens) => storage.getItem(marker) === identify(session);
  const isStillStored = () => {
    const session = stored();
    return session !== null && isSignedOut(session);
  };

  return {
    isSignedOut,
    /**
     * Who the stored session belongs to, unless it was signed out. The client removes it when
     * the server rejects it, not when the network fails, so it stands while there is none.
     */
    kept(): { userId: string; expired: boolean } | null {
      const session = stored();
      const userId = session?.user?.id;
      if (!session?.refresh_token || !userId || isSignedOut(session)) return null;
      return { userId, expired: (session.expires_at ?? 0) * 1000 - Date.now() < EXPIRY_MARGIN_MS };
    },
    /** Returns the access token that was stored, so the server can still revoke it. */
    beginSignOut(): string | null {
      const session = stored();
      if (session) storage.setItem(marker, identify(session));
      removeSession();
      return session?.access_token ?? null;
    },
    completeSignOut() {
      if (!isStillStored()) storage.removeItem(marker);
    },
    /** Call before creating the client, in case the app closed halfway through. */
    finishInterruptedSignOut() {
      if (isStillStored()) removeSession();
      storage.removeItem(marker);
    },
  };
}

export type SessionGuard = ReturnType<typeof createSessionGuard>;
