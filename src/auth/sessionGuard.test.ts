import { describe, expect, it } from 'vitest';
import { createSafeStorage, createSessionGuard } from '@/auth/sessionGuard';

const STORAGE_KEY = 'entreno-auth:test:/';

const sessionWith = (sessionId: string, token: string) => ({
  access_token: `header.${btoa(JSON.stringify({ session_id: sessionId }))}.${token}`,
  refresh_token: `refresh-${token}`,
});

function memory() {
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
  return () => storage as unknown as Storage;
}

const broken = () => {
  throw new Error('storage is blocked');
};

describe('createSafeStorage', () => {
  it('keeps working in memory when storage cannot be opened', () => {
    const storage = createSafeStorage(broken);
    storage.setItem('key', 'value');
    expect(storage.getItem('key')).toBe('value');
    storage.removeItem('key');
    expect(storage.getItem('key')).toBeNull();
  });

  it('does not bring a removed value back when removing fails', () => {
    const storage = createSafeStorage(
      () => ({ getItem: () => 'old', setItem: broken, removeItem: broken }) as unknown as Storage,
    );
    storage.removeItem(STORAGE_KEY);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('lets a sign out go through with blocked storage', () => {
    const storage = createSafeStorage(broken);
    storage.setItem(STORAGE_KEY, JSON.stringify(sessionWith('one', 'first')));
    const guard = createSessionGuard(storage, STORAGE_KEY);
    expect(() => guard.beginSignOut()).not.toThrow();
    expect(guard.isSignedOut(sessionWith('one', 'first'))).toBe(true);
    guard.completeSignOut();
    expect(guard.isSignedOut(sessionWith('one', 'first'))).toBe(false);
  });
});

describe('sign out marker', () => {
  function signedOut(session: ReturnType<typeof sessionWith>) {
    const storage = createSafeStorage(memory());
    storage.setItem(STORAGE_KEY, JSON.stringify(session));
    const guard = createSessionGuard(storage, STORAGE_KEY);
    guard.beginSignOut();
    return { storage, guard };
  }

  it('matches the same session after its tokens rotate, and no other', () => {
    const { guard } = signedOut(sessionWith('one', 'first'));
    expect(guard.isSignedOut(sessionWith('one', 'rotated'))).toBe(true);
    expect(guard.isSignedOut(sessionWith('two', 'first'))).toBe(false);
  });

  it('keeps no token', () => {
    const { storage } = signedOut(sessionWith('one', 'first'));
    const marker = storage.getItem(`${STORAGE_KEY}-signing-out`)!;
    expect(marker).toContain('one');
    expect(marker).not.toContain('first');
    expect(marker).not.toContain(sessionWith('one', 'first').access_token);
  });

  it('identifies a token without the claim without keeping it', () => {
    const opaque = { access_token: 'opaque-access', refresh_token: 'opaque-refresh' };
    const { storage, guard } = signedOut(opaque);
    expect(storage.getItem(`${STORAGE_KEY}-signing-out`)).not.toContain('opaque');
    expect(guard.isSignedOut(opaque)).toBe(true);
    expect(guard.isSignedOut({ ...opaque, refresh_token: 'other-refresh' })).toBe(false);
  });
});
