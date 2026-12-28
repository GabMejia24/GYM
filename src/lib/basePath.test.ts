import { describe, expect, it } from 'vitest';
import { normalizeBase } from '@/lib/basePath';

describe('normalizeBase', () => {
  it.each([
    [undefined, '/'],
    ['', '/'],
    ['/', '/'],
    ['entreno', '/entreno/'],
    ['/entreno', '/entreno/'],
    ['entreno/', '/entreno/'],
    ['//entreno//', '/entreno/'],
    [' /entreno/ ', '/entreno/'],
  ])('turns %j into %s', (value, base) => {
    expect(normalizeBase(value)).toBe(base);
  });
});
