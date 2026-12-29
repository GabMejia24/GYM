import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useAccount } from '@/gym/GymProvider';
import { deviceStore } from '@/offline/deviceStore';
import { soundAlarm } from '@/training/restAlarm';

// The rest between sets, one per account, kept as the time it ends: a locked phone or a reload loses nothing.

/** `end` in ms; `total` in seconds, what the bar is measured against. */
type Rest = { end: number; total: number };

/** Ended longer ago than this, the warning would come from nowhere. */
const LATE_MS = 5000;
/** How long the end of a rest is said. */
const OVER_MS = 5000;

const listeners = new Set<() => void>();
/** Told of each rest that ends with a warning, with its account. */
const ends = new Set<(account: string) => void>();
/** The last of those, for whoever starts listening just after it. */
let ended: { account: string; at: number } | undefined;
const keyOf = (account: string) => `entreno:rest:${account}`;

function read(account: string): Rest | null {
  const found = deviceStore.read(keyOf(account)) as Partial<Rest> | null;
  return found && typeof found.end === 'number' && typeof found.total === 'number' ? (found as Rest) : null;
}

function save(account: string, rest: Rest) {
  ended = undefined;
  deviceStore.set(keyOf(account), JSON.stringify(rest));
  listeners.forEach((listener) => listener());
}

export function dropRest(account: string) {
  ended = undefined;
  deviceStore.remove(keyOf(account));
  listeners.forEach((listener) => listener());
}

/** Takes the place of the one running; with no seconds there is none. */
export function startRest(account: string, seconds: number) {
  if (seconds > 0) save(account, { end: Date.now() + seconds * 1000, total: seconds });
  else dropRest(account);
}

/**
 * The rest of this account, rendering again each second while it runs. When it ends it warns once, and
 * every `onEnd` listening is called, whichever of them saw it first.
 */
export function useRest(onEnd?: () => void) {
  const { userId } = useAccount();
  const [, render] = useReducer((n: number) => n + 1, 0);
  const onEnded = useRef(onEnd);
  onEnded.current = onEnd;

  useEffect(() => {
    let timer: number | undefined;
    const check = () => {
      window.clearTimeout(timer);
      const rest = read(userId);
      const ms = rest ? rest.end - Date.now() : 0;
      if (rest && ms <= 0) {
        // Dropped first, so that it warns only once.
        dropRest(userId);
        if (ms >= -LATE_MS) {
          soundAlarm(rest.end + LATE_MS);
          ended = { account: userId, at: Date.now() };
          ends.forEach((listener) => listener(userId));
        }
        return;
      }
      // Up to the next change of the second shown.
      if (rest) timer = window.setTimeout(check, ms % 1000 || 1000);
      render();
    };
    const heard = (account: string) => {
      if (account === userId) onEnded.current?.();
    };
    ends.add(heard);
    // Such as after a reload, when the alarm sees it end before the screen listens.
    const since = ended ? Date.now() - ended.at : -1;
    if (ended && since >= 0 && since < OVER_MS) heard(ended.account);
    check();
    listeners.add(check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      listeners.delete(check);
      ends.delete(heard);
      document.removeEventListener('visibilitychange', check);
    };
  }, [userId]);

  const rest = read(userId);
  return {
    left: rest ? Math.max(0, Math.ceil((rest.end - Date.now()) / 1000)) : 0,
    total: rest?.total ?? 0,
    start: useCallback((seconds: number) => startRest(userId, seconds), [userId]),
    add: useCallback(
      (seconds: number) => {
        const running = read(userId);
        if (running) save(userId, { end: running.end + seconds * 1000, total: running.total + seconds });
      },
      [userId],
    ),
    skip: useCallback(() => dropRest(userId), [userId]),
  };
}

/** The rest, and whether one has just ended: for a moment, and not once another starts. */
export function useRestOver() {
  const [over, setOver] = useState(false);
  const rest = useRest(() => setOver(true));
  if (over && rest.left > 0) setOver(false);

  useEffect(() => {
    if (!over) return;
    const timer = window.setTimeout(() => setOver(false), OVER_MS);
    return () => window.clearTimeout(timer);
  }, [over]);

  return { rest, over: over && !rest.left };
}
