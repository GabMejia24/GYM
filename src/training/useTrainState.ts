import { useCallback, useEffect, useRef, useState } from 'react';
import { deviceStore } from '@/offline/deviceStore';
import type { Draft } from '@/training/entry';
import type { Workout } from '@/training/types';
import { dropRest } from '@/training/useRest';
import { exerciseUpNext, isDone } from '@/training/workout';

/**
 * Where the user is in a workout: the exercise on screen and its place, what was typed for each and not
 * noted yet, and the same of the sets being corrected, by set id. Kept on the phone, per account and workout.
 */
export type TrainState = {
  id: string;
  place: number;
  drafts: Record<string, Draft>;
  /** The set whose editor is open; shown when its exercise is. */
  correcting: string | null;
  corrections: Record<string, Draft>;
};

const prefixOf = (account: string) => `entreno:train:${account}:`;

/** Of a workout that is over: where it was, and its rest. */
export function dropTraining(account: string) {
  deviceStore.keys(prefixOf(account)).forEach(deviceStore.remove);
  dropRest(account);
}

/** The exercise shown: the one kept, else whatever is at its place now. */
export function placeOf(workout: Workout, state: Pick<TrainState, 'id' | 'place'>) {
  const found = workout.exercises.findIndex((e) => e.id === state.id);
  return found >= 0 ? found : Math.max(0, Math.min(state.place, workout.exercises.length - 1));
}

/** What another screen asks for on the way here: one exercise, or to go on with the workout. */
export type Arrival = { exerciseId?: string; resume?: boolean };

function restore(key: string, workout: Workout, { exerciseId, resume }: Arrival): TrainState {
  const kept = deviceStore.read(key) as Partial<TrainState> | null;
  const typed = (found: unknown) => (found && typeof found === 'object' ? (found as TrainState['drafts']) : {});
  const drafts = typed(kept?.drafts);
  const corrections = typed(kept?.corrections);
  const correcting = typeof kept?.correcting === 'string' ? kept.correcting : null;
  const has = (e: Workout['exercises'][number]) => e.id === exerciseId;
  // To go on is not to go back to one there is nothing left to do in.
  const spent = resume && workout.exercises.some((e) => e.id === kept?.id && (e.skipped || isDone(e)));
  const stay = spent ? (exerciseUpNext(workout) ?? kept?.id) : kept?.id;
  const wanted = workout.exercises.some(has) ? exerciseId : stay;
  const place = placeOf(workout, { id: wanted ?? exerciseUpNext(workout) ?? '', place: kept?.place ?? 0 });
  return { id: workout.exercises[place]?.id ?? '', place, drafts, correcting, corrections };
}

/** `write` changes it at once: a second tap in the same frame sees the first one. */
export function useTrainState(account: string, workout: Workout, arrival: Arrival) {
  const key = `${prefixOf(account)}${workout.id}`;
  const [state, setState] = useState(() => restore(key, workout, arrival));
  const latest = useRef(state);

  const write = useCallback(
    (change: (state: TrainState) => TrainState) => {
      latest.current = change(latest.current);
      deviceStore.set(key, JSON.stringify(latest.current));
      setState(latest.current);
    },
    [key],
  );

  // The first time in this workout nothing of another one stays. What is on screen is kept from the start,
  // also when it was asked for, and put right when the exercise it points at has gone or moved.
  useEffect(() => {
    const stored = deviceStore.get(key);
    if (stored === null) dropTraining(account);
    const place = placeOf(workout, latest.current);
    const id = workout.exercises[place]?.id ?? '';
    if (stored !== JSON.stringify({ ...latest.current, id, place })) write((s) => ({ ...s, id, place }));
  }, [account, workout, key, write]);

  return [state, write, latest] as const;
}
