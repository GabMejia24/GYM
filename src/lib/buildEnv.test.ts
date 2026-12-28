import { describe, expect, it } from 'vitest';
import { checkBuildEnv } from '@/lib/buildEnv';

const url = 'https://example.supabase.co';
const key = 'sb_publishable_test';
const env = (overrides: Record<string, string> = {}) => ({
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_PUBLISHABLE_KEY: key,
  ...overrides,
});

describe('checkBuildEnv', () => {
  it('accepts an https address and a publishable key', () => {
    expect(() => checkBuildEnv(env())).not.toThrow();
  });

  it.each(['', 'http://localhost:54321', 'example.supabase.co'])('rejects the address %j', (value) => {
    expect(() => checkBuildEnv(env({ VITE_SUPABASE_URL: value }))).toThrow('VITE_SUPABASE_URL');
  });

  it.each(['', 'sb_secret_value', 'eyJhbGciOiJIUzI1NiJ9.value.sig'])('rejects a key that is not publishable', (value) => {
    expect(() => checkBuildEnv(env({ VITE_SUPABASE_PUBLISHABLE_KEY: value }))).toThrow(
      'VITE_SUPABASE_PUBLISHABLE_KEY',
    );
  });

  it('rejects a secret key under any other public name', () => {
    expect(() => checkBuildEnv(env({ VITE_OTHER: 'sb_secret_value' }))).toThrow('VITE_OTHER');
  });

  it('never repeats the value', () => {
    let message = '';
    try {
      checkBuildEnv(env({ VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_do_not_print' }));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toBe('');
    expect(message).not.toContain('do_not_print');
  });
});
