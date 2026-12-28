import { useEffect, useRef, useState } from 'react';
import { useGym } from '@/gym/GymProvider';
import { MUSCLE_LABEL, searchExercises } from '@/gym/labels';
import { ExerciseForm } from '@/gym/sheets/ExerciseForm';
import type { Exercise } from '@/gym/types';
import { Sheet } from '@/ui/Sheet';

type Props = {
  /** The ids already in the session. */
  taken: string[];
  onPick: (exercise: Pick<Exercise, 'id' | 'measure'>) => void;
  onClose: () => void;
};

/** Chooses an exercise for a session, or creates one on the spot. */
export function PickExerciseSheet({ taken, onPick, onClose }: Props) {
  const { exercises } = useGym();
  const [text, setText] = useState('');
  const [creating, setCreating] = useState(false);
  /** Once opened, the form stays, hidden, so that going back to the list loses nothing typed. */
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [edited, setEdited] = useState(false);
  // The form answers after saving, and must reach the session as it is by then.
  const pick = useRef(onPick);
  pick.current = onPick;
  // Each view takes away the button that led to it, so its title takes the focus.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => body.current!.closest('dialog')!.querySelector('h2')!.focus(), [creating]);
  function create() {
    setStarted(true);
    setCreating(true);
  }
  const found = searchExercises(exercises, text).filter((exercise) => !taken.includes(exercise.id));

  return (
    <Sheet
      title={creating ? 'Crear ejercicio' : 'Agregar ejercicio'}
      busy={busy}
      // Also with the form hidden behind the list: closing would lose what it holds.
      keep={edited}
      onClose={onClose}
    >
      <div ref={body}>
        {started && (
          <div hidden={!creating}>
            <div className="stack">
              <button className="link more" type="button" disabled={busy} onClick={() => setCreating(false)}>
                Volver a la lista
              </button>
              <ExerciseForm
                name={text.trim()}
                onSaved={(saved) => pick.current(saved)}
                onBusy={setBusy}
                onEdited={setEdited}
              />
            </div>
          </div>
        )}
        {!creating && (
          <div className="stack">
            <input
              className="search"
              type="search"
              aria-label="Buscar ejercicio"
              placeholder="Buscar por nombre o músculo"
              maxLength={60}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <button className="button secondary large" type="button" onClick={create}>
              Crear uno nuevo
            </button>
            {found.length > 0 ? (
              <ul className="rows">
                {found.map((exercise) => (
                  <li key={exercise.id}>
                    <button className="pick what" type="button" onClick={() => onPick(exercise)}>
                      <span className="name">{exercise.name}</span>
                      <small>{MUSCLE_LABEL[exercise.muscle]}</small>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">No hay ninguno para agregar.</p>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
