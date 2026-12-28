import { describe, expect, it } from 'vitest';
import { authStorageKey } from '@/auth/storageKey';

describe('authStorageKey', () => {
  it('is named after this app, the project and the path', () => {
    expect(authStorageKey('https://abc.supabase.co', '/GYM/')).toBe('entreno-auth:abc:/GYM/');
  });

  it('differs between projects and between sites on the same origin', () => {
    const keys = [
      authStorageKey('https://one.supabase.co', '/GYM/'),
      authStorageKey('https://two.supabase.co', '/GYM/'),
      authStorageKey('https://one.supabase.co', '/other/'),
    ];
    expect(new Set(keys).size).toBe(3);
  });
});
