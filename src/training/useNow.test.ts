import { renderHook } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useNow } from '@/training/useNow';

afterEach(() => void vi.useRealTimers());

describe('useNow', () => {
  it('reads the time again once it listens for it, so that none passes unheard', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const { result } = renderHook(() => {
      const now = useNow();
      // Before the hook listens: nothing tells it of this change.
      useLayoutEffect(() => void vi.setSystemTime(5000), []);
      return now;
    });
    expect(result.current).toBe(5000);
  });
});
