import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareSound } from '@/training/restAlarm';
import { dropRest, startRest, useRest } from '@/training/useRest';

vi.mock('@/gym/GymProvider', () => ({ useAccount: () => ({ userId: 'user-a' }) }));

const vibrate = vi.fn();
const tones = vi.fn();

/** Only what the alarm asks of Web Audio. */
class FakeAudio {
  state = 'running';
  currentTime = 0;
  destination = {};
  resume = () => Promise.resolve();
  createOscillator = () => ({ type: '', frequency: { value: 0 }, connect: (next: unknown) => next, start: tones, stop() {} });
  createGain = () => ({
    gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
    connect() {},
  });
}

const START = new Date(2027, 0, 11, 12, 0, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  vi.stubGlobal('AudioContext', FakeAudio);
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
  vibrate.mockClear();
  tones.mockClear();
  prepareSound();
});
afterEach(() => {
  dropRest('user-a');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (seconds: number) => act(() => void vi.advanceTimersByTime(seconds * 1000));
/** The clock moves on while the timers of the page stand still, as with the phone locked. */
const sleep = (seconds: number) =>
  act(() => {
    vi.setSystemTime(Date.now() + seconds * 1000);
    document.dispatchEvent(new Event('visibilitychange'));
  });

describe('useRest', () => {
  it('counts down to the time it ends, kept per account', () => {
    const { result } = renderHook(() => useRest());
    expect(result.current.left).toBe(0);
    act(() => result.current.start(90));
    expect(result.current).toMatchObject({ left: 90, total: 90 });
    pass(10);
    expect(result.current.left).toBe(80);
    expect(JSON.parse(localStorage.getItem('entreno:rest:user-a')!)).toEqual({ end: START.getTime() + 90_000, total: 90 });
  });

  it('takes off the time the app was asleep, and keeps it across a reload', () => {
    const first = renderHook(() => useRest());
    act(() => first.result.current.start(90));
    sleep(60);
    expect(first.result.current.left).toBe(30);
    first.unmount();
    expect(renderHook(() => useRest()).result.current).toMatchObject({ left: 30, total: 90 });
  });

  it('adds time and can be skipped, with no warning', () => {
    const { result } = renderHook(() => useRest());
    act(() => result.current.start(90));
    act(() => result.current.add(15));
    expect(result.current).toMatchObject({ left: 105, total: 105 });
    act(() => result.current.skip());
    expect(result.current.left).toBe(0);
    pass(200);
    expect(vibrate).not.toHaveBeenCalled();
    expect(tones).not.toHaveBeenCalled();
  });

  it('warns once at zero, with sound and vibration', () => {
    const ended = vi.fn();
    const { result, unmount } = renderHook(() => useRest(ended));
    act(() => result.current.start(30));
    pass(31);
    expect(result.current.left).toBe(0);
    pass(60);
    sleep(1);
    unmount();
    renderHook(() => useRest(ended));
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(tones).toHaveBeenCalled();
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('tells every listener of the one warning, whoever saw the end first', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { result } = renderHook(() => useRest(first));
    renderHook(() => useRest(second));
    act(() => result.current.start(30));
    pass(31);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('warns on coming back just after it ended', () => {
    const { result } = renderHook(() => useRest());
    act(() => result.current.start(30));
    sleep(34);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('says nothing when it ended more than 5 s before coming back', () => {
    startRest('user-a', 30);
    vi.setSystemTime(Date.now() + 36_000);
    const { result } = renderHook(() => useRest());
    expect(result.current.left).toBe(0);
    expect(vibrate).not.toHaveBeenCalled();
    expect(tones).not.toHaveBeenCalled();
    expect(localStorage.getItem('entreno:rest:user-a')).toBeNull();
  });

  it('does not start a rest of nothing', () => {
    startRest('user-a', 90);
    startRest('user-a', 0);
    expect(localStorage.getItem('entreno:rest:user-a')).toBeNull();
  });
});
