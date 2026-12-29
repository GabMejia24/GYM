import { useState } from 'react';
import { useGym } from '@/gym/GymProvider';
import { MUSCLE_LABEL, searchExercises } from '@/gym/labels';
import type { Exercise, Muscle } from '@/gym/types';

type Props = {
  /** The muscle of the one being swapped, whose kind is proposed first; none when adding. */
  muscle?: Muscle;
  /** The ids already in the workout. */
  taken: string[];
  /** `at` is the time stamp of the tap. */
  onPick: (exercise: Exercise, at: number) => void;
};

/** Chooses an exercise of the library for this workout. What the sheet of "Más" shows to swap or add one. */
export function ExerciseChoice({ muscle, taken, onPick }: Props) {
  const { exercises } = useGym();
  const [text, setText] = useState('');
  const found = searchExercises(exercises, text).filter((exercise) => !taken.includes(exercise.id));
  const groups = muscle
    ? [
        { title: `Del mismo músculo: ${MUSCLE_LABEL[muscle]}`, list: found.filter((e) => e.muscle === muscle) },
        { title: 'Otros', list: found.filter((e) => e.muscle !== muscle) },
      ]
    : [{ title: 'Ejercicios', list: found }];

  return (
    <div className="stack">
      <input
        className="search"
        type="search"
        aria-label="Buscar ejercicio"
        placeholder="Nombre o músculo"
        maxLength={60}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {groups.map(
        ({ title, list }) =>
          list.length > 0 && (
            <div key={title}>
              <h3 className={muscle ? 'choice-title' : 'sr'}>{title}</h3>
              <ul className="rows" aria-label={title}>
                {list.map((exercise) => (
                  <li key={exercise.id}>
                    <button className="pick what" type="button" onClick={(event) => onPick(exercise, event.timeStamp)}>
                      <span className="name">{exercise.name}</span>
                      <small>{MUSCLE_LABEL[exercise.muscle]}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ),
      )}
      {!found.length && <p className="empty">No hay ninguno para elegir.</p>}
    </div>
  );
}
