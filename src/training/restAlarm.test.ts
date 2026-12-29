import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tones = vi.fn();
let made: FakeAudio[] = [];

/** A context the browser has put to sleep: it plays only once `wake` answers its `resume`. */
class FakeAudio {
  state = 'suspended';
  currentTime = 0;
  destination = {};
  wake = () => {};
  resume = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        this.wake = () => {
          this.state = 'running';
          resolve();
        };
      }),
  );
  createOscillator = () => ({ type: '', frequency: { value: 0 }, connect: (next: unknown) => next, start: tones, stop() {} });
  createGain = () => ({
    gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
    connect() {},
  });
  constructor() {
    made.push(this);
  }
}

/** The module keeps its context, so each test takes a new one. */
const load = () => import('@/training/restAlarm');

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudio);
  made = [];
  tones.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the sound of the alarm', () => {
  it('is not set up inside a tap: that waits for the tap to be over', async () => {
    const { unlockSound } = await load();
    unlockSound();
    expect(made).toHaveLength(0);
    vi.runAllTimers();
    expect(made).toHaveLength(1);
    unlockSound();
    vi.runAllTimers();
    expect(made).toHaveLength(1);
    expect(made[0]!.resume).toHaveBeenCalledTimes(1);
  });

  it('plays once a sleeping context wakes in time', async () => {
    const { prepareSound, soundAlarm } = await load();
    prepareSound();
    soundAlarm(Date.now() + 5000);
    expect(tones).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 1000);
    made[0]!.wake();
    await vi.runAllTimersAsync();
    expect(tones).toHaveBeenCalledTimes(2);
  });

  it('schedules nothing when it wakes too late, such as on the next tap', async () => {
    const { prepareSound, soundAlarm } = await load();
    prepareSound();
    soundAlarm(Date.now() + 5000);
    vi.setSystemTime(Date.now() + 60_000);
    made[0]!.wake();
    await vi.runAllTimersAsync();
    expect(tones).not.toHaveBeenCalled();
  });
});
