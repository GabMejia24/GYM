import { useEffect, useReducer } from 'react';
import { useAccount } from '@/gym/GymProvider';
import { deviceStore } from '@/offline/deviceStore';
import { ACTIVITIES } from '@/training/activities';
import type { Activity, Cardio } from '@/training/types';
import { localDate } from '@/training/workout';

/** Real times in ms; `to` is null while it runs. */
type Stretch = { from: number; to: number | null };
/** `id` is the one of the entry it will be, so that finishing twice saves one. */
/** `date` is the local day it started on, whatever time zone it ends in; missing in one started before it was kept. */
type Kept = { id: string; activity: Activity; date?: string; stretches: Stretch[] };

const keyOf = (account: string) => `entreno:cardio:${account}`;

function read(key: string): Kept | null {
  const found = deviceStore.read(key) as Partial<Kept> | null;
  const sound =
    typeof found?.id === 'string' &&
    ACTIVITIES.some((a) => a.value === found.activity) &&
    Array.isArray(found.stretches) &&
    found.stretches.length > 0 &&
    found.stretches.every((s) => typeof s?.from === 'number' && (s.to === null || typeof s.to === 'number'));
  return sound ? (found as Kept) : null;
}

/** A clock set back counts as no time, never as time taken away. */
const elapsed = ({ stretches }: Kept, now: number) =>
  Math.floor(stretches.reduce((ms, { from, to }) => ms + Math.max(0, (to ?? now) - from), 0) / 1000);

const isRunning = (kept: Kept) => kept.stretches.at(-1)!.to === null;

function entryOf(kept: Kept): Cardio {
  const started = new Date(kept.stretches[0]!.from);
  return {
    id: kept.id,
    activity: kept.activity,
    date: typeof kept.date === 'string' ? kept.date : localDate(started),
    startedAt: started.toISOString(),
    seconds: elapsed(kept, Date.now()),
    manual: false,
    deleted: false,
  };
}

/**
 * The stopwatch of this account, kept as stretches of real time: it goes on with the app closed. Each
 * change reads what is kept, so a second tap, or another tab, finds it as it is by then.
 */
export function useStopwatch() {
  const { userId } = useAccount();
  const key = keyOf(userId);
  const [, render] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const written = (event: StorageEvent) => {
      if (event.key === key || event.key === null) render();
    };
    window.addEventListener('storage', written);
    return () => window.removeEventListener('storage', written);
  }, [key]);

  function write(kept: Kept | null) {
    if (kept) deviceStore.set(key, JSON.stringify(kept));
    else deviceStore.remove(key);
    render();
  }

  const kept = read(key);
  const running = !!kept && isRunning(kept);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(render, 250);
    document.addEventListener('visibilitychange', render);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', render);
    };
  }, [running]);

  function pause() {
    const found = read(key);
    if (!found || !isRunning(found)) return;
    const { from } = found.stretches.at(-1)!;
    write({ ...found, stretches: [...found.stretches.slice(0, -1), { from, to: Math.max(from, Date.now()) }] });
  }

  return {
    activity: kept?.activity ?? null,
    running,
    seconds: kept ? elapsed(kept, Date.now()) : 0,
    /** False while what is kept would be lost with the app. */
    persisted: !deviceStore.inMemory(key),
    start(activity: Activity) {
      if (read(key)) return;
      const now = new Date();
      write({ id: crypto.randomUUID(), activity, date: localDate(now), stretches: [{ from: now.getTime(), to: null }] });
    },
    pause,
    resume() {
      const found = read(key);
      if (!found || isRunning(found)) return;
      write({ ...found, stretches: [...found.stretches, { from: Date.now(), to: null }] });
    },
    /** The entry it would be if finished now; null when there is none. */
    peek(): Cardio | null {
      const found = read(key);
      return found ? entryOf(found) : null;
    },
    /**
     * Stores its entry with `store`, or `asked` in its place, and ends it only once the phone has it;
     * until then it stays, paused. Null when there is none, or it is not the one asked about.
     */
    finish(store: (entry: Cardio) => boolean, asked?: Cardio): { entry: Cardio; stored: boolean } | null {
      const found = read(key);
      if (!found || (asked && asked.id !== found.id)) {
        // Another tab ended it, and this one has not been told yet.
        render();
        return null;
      }
      const entry = asked ?? entryOf(found);
      const stored = store(entry);
      // Saved again under the same id, so trying once more notes no second one.
      if (stored) write(null);
      else pause();
      return { entry, stored };
    },
    discard: () => write(null),
  };
}
