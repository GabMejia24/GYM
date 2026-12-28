import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { ErrorText } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import { inUse } from '@/gym/messages';
import { AddToSession } from '@/gym/sheets/AddToSession';
import { ExerciseForm } from '@/gym/sheets/ExerciseForm';
import type { Exercise } from '@/gym/types';
import { useSave } from '@/gym/useSave';
import { Sheet } from '@/ui/Sheet';

type Props = { exercise?: Exercise; name?: string; onClose: () => void };

export function ExerciseSheet({ exercise, name, onClose }: Props) {
  const { sessions } = useGym();
  const [saving, setSaving] = useState(false);
  const [edited, setEdited] = useState(false);
  const [adding, setAdding] = useState(false);
  const archive = useSave();
  const unsaved = useId();
  const navigate = useNavigate();
  // Both leave the sheet, so they wait until nothing typed would be lost.
  const held = saving || archive.busy || edited;

  function archiveIt(id: string) {
    const used = sessions.filter((s) => s.items.some((item) => item.exerciseId === id)).map((s) => s.name);
    if (used.length) archive.setError(inUse(used));
    else void archive.save((api) => api.archiveExercise(id, true), onClose);
  }

  return (
    <Sheet title={exercise?.name ?? 'Crear ejercicio'} busy={saving || archive.busy} keep={edited} onClose={onClose}>
      <div className="stack">
        <ExerciseForm
          initial={exercise}
          name={name}
          onSaved={onClose}
          onBusy={setSaving}
          onEdited={setEdited}
          blocked={archive.busy}
        />
        {exercise && (
          <>
            <button
              className="button secondary large"
              type="button"
              aria-expanded={adding}
              disabled={held}
              aria-describedby={edited ? unsaved : undefined}
              onClick={() => setAdding(!adding)}
            >
              Agregar a una sesión
            </button>
            {adding && !held && (
              <AddToSession exercise={exercise} onAdded={(id) => void navigate(`/rutina/${id}`)} />
            )}
            <ErrorText>{archive.error}</ErrorText>
            <button
              className="button secondary large"
              type="button"
              disabled={held}
              aria-describedby={edited ? unsaved : undefined}
              onClick={() => archiveIt(exercise.id)}
            >
              Archivar ejercicio
            </button>
            {edited && (
              <p id={unsaved} className="muted">
                Guarda o descarta los cambios antes de archivar o agregar.
              </p>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
