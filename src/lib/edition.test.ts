import { beforeAll, describe, expect, it, vi } from 'vitest';
import { APP_NAME, SHORT_NAME } from '@/lib/edition';

type Fs = { readFileSync: (path: string) => { readUInt32BE: (at: number) => number } };
let fs: Fs;

beforeAll(async () => {
  fs = await vi.importActual<Fs>('node:fs');
});

describe('edition', () => {
  it('names the app', () => {
    expect(APP_NAME).toBe('Mi entreno');
    expect(SHORT_NAME).toBe('Entreno');
  });

  it.each([
    ['icon-192.png', 192],
    ['icon-512.png', 512],
    ['icon-maskable-512.png', 512],
    ['apple-touch-icon.png', 180],
  ])('ships %s at %i px', (file, size) => {
    // Width sits at byte 16 of a PNG.
    expect(fs.readFileSync(`public/${file}`).readUInt32BE(16)).toBe(size);
  });
});
