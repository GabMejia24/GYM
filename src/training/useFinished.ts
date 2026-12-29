import { useAccount, useGym } from '@/gym/GymProvider';
import type { FinishedWorkout } from '@/gym/types';
import { createOutbox } from '@/offline/outbox';
import { finishedWorkouts, isWorkout } from '@/training/documents';
import { useTraining } from '@/training/TrainingProvider';
import { isDone, localDate } from '@/training/workout';

/** The exercises of the library completed today in that session, of the workouts still on the phone. */
export function useDoneToday(sessionId: string): Set<string> {
  useTraining();
  const { userId } = useAccount();
  const today = localDate(new Date());
  const done = createOutbox(userId, () => {})
    .list()
    .filter(isWorkout)
    .map((doc) => doc.body)
    .filter((w) => w.finishedAt && !w.discarded && w.date === today && w.sessionId === sessionId)
    .flatMap((w) => w.exercises.filter(isDone).map((e) => e.exerciseId));
  return new Set(done);
}

export function useFinished(): FinishedWorkout[] {
  // Its value changes with the documents on the phone, which are read again then.
  useTraining();
  const { userId } = useAccount();
  const { recent } = useGym();
  return finishedWorkouts(createOutbox(userId, () => {}).list(), recent);
}
