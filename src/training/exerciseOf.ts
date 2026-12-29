import type { Exercise } from '@/gym/types';
import type { WorkoutExercise } from '@/training/types';

/** An open workout can name an exercise that the data read does not have. */
export function exerciseOf(exercises: Exercise[], e: WorkoutExercise): Exercise {
  return (
    exercises.find((x) => x.id === e.exerciseId) ?? {
      id: e.exerciseId,
      name: 'Ejercicio que ya no está',
      muscle: 'other',
      // With a weight to it, so that a check never makes one up.
      equipment: 'machine',
      measure: e.measure,
      perSide: e.perSide,
      isBasic: false,
      note: '',
      custom: false,
      archived: true,
    }
  );
}
