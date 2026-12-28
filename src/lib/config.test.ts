import { describe, expect, it } from 'vitest';
import { readConfig } from '@/lib/config';

const url = 'https://example.supabase.co';

describe('readConfig', () => {
  it('returns url and key when both are present', () => {
    expect(readConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: 'test-key' })).toEqual({
      ok: true,
      url,
      key: 'test-key',
    });
  });

  it('names every missing or blank variable', () => {
    expect(readConfig({ VITE_SUPABASE_URL: '  ' })).toEqual({
      ok: false,
      missing: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'],
    });
  });

  it('treats an address that is not http(s) as missing instead of crashing later', () => {
    expect(readConfig({ VITE_SUPABASE_URL: 'abc', VITE_SUPABASE_PUBLISHABLE_KEY: 'test-key' })).toEqual({
      ok: false,
      missing: ['VITE_SUPABASE_URL'],
    });
  });
});
