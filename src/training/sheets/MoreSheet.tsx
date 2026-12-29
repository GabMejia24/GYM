import { type RefObject, useEffect, useRef, useState } from 'react';
import { Options } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import type { Exercise } from '@/gym/types';
import { NoteField, useNote } from '@/training/NoteField';
import { Plates } from '@/training/Plates';
import { ExerciseChoice } from '@/training/sheets/SwapSheet';
import type { Workout, WorkoutExercise } from '@/training/types';
import { addExercise, changeSet, skipExercise, swapExercise } from '@/training/workout';
import { Sheet } from '@/ui/Sheet';

/** The server takes no more for one workout. */
const MAX_EXERCISES = 30;
const FULL = `Un entreno admite hasta ${MAX_EXERCISES} ejercicios.`;

const RIR = ['0', '1', '2', '3', '4'].map((value) => ({ value, label: value === '4' ? '4+' : value }));

type Props = {
  draft:RefObject<string|null>;
  workout: Workout;
  current: WorkoutExercise;
  exercise: Exercise;
  /**
   * The weight of the set at hand, in the unit chosen; null while there is none, and undefined with no
   * field to write it in and no set done to take it from.
   */
  weight: number | null | undefined;
  /** Saves on the workout as stored; false when nothing was saved. */
  change: (apply: (w: Workout) => Workout) => boolean;
  /**
   * An exercise was swapped for another, or added: the workout as it was left, which to show, and when it
   * was tapped. The same goes for skipping.
   */
  onNew: (after: Workout, id: string, at: number) => void;
  onSkip: (after: Workout, skipped: boolean, at: number) => void;
  onClose: () => void;
};

/** What is kept out of the way of noting sets. Everything here holds for this workout only. */
export function MoreSheet({ draft, workout, current, exercise, weight, change, onNew, onSkip, onClose }: Props) {
  const { settings } = useGym();
  const [view, setView] = useState<'more' | 'swap' | 'add'>('more');
  // How many times the limit was run into, so that each one is announced.
  const [full, setFull] = useState(0);
  const { unit } = settings;
  const last = current.done.at(-1);

  // Each view takes away the button that led to it, so the title takes the focus.
  const body = useRef<HTMLDivElement>(null);
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current !== view) body.current!.closest('dialog')!.querySelector('h2')!.focus();
    shown.current = view;
  }, [view]);

  function open(next: 'swap' | 'add') {
    if (grows(next, current) && workout.exercises.length >= MAX_EXERCISES) return setFull((times) => times + 1);
    setView(next);
  }

  function pick(picked: Exercise, at: number) {
    let after: Workout | undefined;
    let added: string | undefined;
    let over = false;
    // All checked on the stored copy, which may have changed since the list was shown.
    const kept = change((w) => {
      const target = w.exercises.find((e) => e.id === current.id);
      if (w.exercises.some((e) => e.exerciseId === picked.id) || (view === 'swap' && !target)) return w;
      if (w.exercises.length >= MAX_EXERCISES && (view === 'add' || grows('swap', target!))) {
        over = true;
        return w;
      }
      const next =
        view === 'swap' ? swapExercise(w, current.id, picked) : addExercise(w, picked, settings.restSeconds);
      added = next.exercises.find((e) => !w.exercises.some((old) => old.id === e.id))?.id;
      return (after = next);
    });
    if (over) {
      setView('more');
      return setFull((times) => times + 1);
    }
    if (!kept || !after || !added) return onClose();
    onNew(after, added, at);
  }

  function skip(at: number) {
    const skipped = !current.skipped;
    let after: Workout | undefined;
    const kept = change((w) => (after = skipExercise(w, current.id, skipped)));
    if (kept && after) onSkip(after, skipped, at);
    else onClose();
  }

  // On the set the sheet names, even if another has been noted since; nothing if it is gone.
  function rir(value: string) {
    change((w) => changeSet(w, last!.id, { rir: Number(value) === last!.rir ? null : Number(value) }));
  }

  const title = view === 'swap' ? 'Cambiar ejercicio' : view === 'add' ? 'Añadir ejercicio' : exercise.name;

  return (
    <Sheet title={title} onClose={onClose}>
      <div ref={body}>
        {view === 'more' ? (
          <div className="stack">
            <p className="muted">Los cambios valen solo para este entreno. Tu rutina no cambia.</p>
            {exercise.note && (
              <div className="callout">
                <p className="muted">Nota del ejercicio</p>
                <p className="name">{exercise.note}</p>
              </div>
            )}
            <TodayNote draft={draft} key={current.id} current={current} change={change} />
            <Options
              label="RIR: cuántas más podías hacer (opcional)"
              options={RIR}
              value={last?.rir == null ? '' : String(last.rir)}
              onChange={rir}
              disabled={!last}
              hint={last ? `De la serie ${current.done.length}, la última hecha.` : 'Anota una serie para marcar su RIR.'}
            />
            {exercise.equipment === 'barbell' && weight !== undefined && (
              <Plates weight={weight} unit={unit} bar={settings.bars[unit]} plates={settings.plates[unit]} />
            )}
            {full > 0 && (
              <p key={full} className="message" role="alert">
                {FULL}
              </p>
            )}
            <button className="button secondary large" type="button" onClick={() => open('swap')}>
              Cambiar ejercicio
            </button>
            <button className="button secondary large" type="button" onClick={() => open('add')}>
              Añadir ejercicio
            </button>
            <button className="button secondary large" type="button" onClick={(event) => skip(event.timeStamp)}>
              {current.skipped ? 'No saltar' : 'Saltar hoy'}
            </button>
          </div>
        ) : (
          <div className="stack">
            <button className="link more" type="button" onClick={() => setView('more')}>
              Volver
            </button>
            <ExerciseChoice
              muscle={view === 'swap' ? exercise.muscle : undefined}
              taken={workout.exercises.map((e) => e.exerciseId)}
              onPick={pick}
            />
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Whether it leaves one more exercise: a swap keeps the old one when it has something of today. */
const grows = (how: 'swap' | 'add', e: WorkoutExercise) => how === 'add' || e.done.length > 0 || !!e.note;

function TodayNote({ current, change, draft }: Pick<Props, 'current' | 'change' | 'draft'>) {
  const note = useNote(current.note, (text) => {
    let found = false;
    const kept = change((w) => {
      const exercises = w.exercises.map((e) => {
        if (e.id !== current.id) return e;
        found = true;
        return e.note === text ? e : { ...e, note: text };
      });
      return exercises.some((e, i) => e !== w.exercises[i]) ? { ...w, exercises } : w;
    });
    // Unchanged counts as saved; gone with its exercise does not.
    if (kept || found) draft.current=null;
    return kept || found;
  });
  return <NoteField label="Nota de hoy" note={{...note,type(text){draft.current=text;note.type(text);}}} />;
}
