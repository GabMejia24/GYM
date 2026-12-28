import { describe, expect, it, vi } from 'vitest';
import { dropOldCaches } from '@/lib/oldCaches';

function caches(...names: string[]) {
  const left = new Set(names);
  return {
    left,
    storage: {
      keys: async () => [...left],
      delete: async (name: string) => left.delete(name),
    },
  };
}

describe('dropOldCaches', () => {
  it('deletes exactly the caches of the old app', async () => {
    const { left, storage } = caches('gym-v1', 'gym-', 'entreno-precache-v2', 'workbox-gym-x', 'Gym-v1', 'gym.data');
    await dropOldCaches(storage);
    expect([...left]).toEqual(['entreno-precache-v2', 'workbox-gym-x', 'Gym-v1', 'gym.data']);
  });

  it('leaves localStorage alone', async () => {
    localStorage.setItem('gym-data', 'x');
    await dropOldCaches(caches('gym-v1').storage);
    expect(localStorage.getItem('gym-data')).toBe('x');
    localStorage.clear();
  });

  it.each([
    ['there is no cache storage', undefined],
    ['listing fails', { keys: () => Promise.reject(new Error('denied')), delete: vi.fn() }],
    ['deleting fails', { keys: async () => ['gym-v1'], delete: () => Promise.reject(new Error('denied')) }],
  ])('fails silently when %s', async (_, storage) => {
    await expect(dropOldCaches(storage)).resolves.toBeUndefined();
  });

  it('takes the cache storage of the browser by default', async () => {
    const { left, storage } = caches('gym-v1');
    vi.stubGlobal('caches', storage);
    await dropOldCaches();
    expect(left.size).toBe(0);
    vi.unstubAllGlobals();
  });
});
