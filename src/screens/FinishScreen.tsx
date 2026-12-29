import { FinishRecords } from '@/training/FinishRecords';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { Options } from '@/gym/fields';
import { useAccount } from '@/gym/GymProvider';
import { Screen } from '@/screens/Screen';
import { dayName } from '@/training/days';
import { Lost } from '@/training/Lost';
import { NoteField, useNote } from '@/training/NoteField';
import { SavingWarning } from '@/training/SavingWarning';
import { WorkoutTime } from '@/training/Timers';
import { useTraining } from '@/training/TrainingProvider';
import type { Workout } from '@/training/types';
import { dropTraining } from '@/training/useTrainState';
import { isDone, isPast, lastNoted } from '@/training/workout';
import { ConfirmSheet } from '@/ui/ConfirmSheet';

// '' stands for none chosen, which no button has.
const FEELINGS: { value: NonNullable<Workout['feeling']> | ''; label: string }[] = [
  { value: 'low', label: 'Flojo' },
  { value: 'good', label: 'Bien' },
  { value: 'strong', label: 'Fuerte' },
];

/** Planned sets not done. What was skipped or checked off misses none. */
const missingSets = (w: Workout) =>
  w.exercises.reduce((sum, e) => sum + (e.skipped || isDone(e) ? 0 : e.sets - e.done.length), 0);

/** What Hoy is told on arrival; undefined while the workout has not been ended here. */
type Told = { saved: string } | null | undefined;

/** The end of a workout. Nothing is finished until the button says so. */
export function FinishScreen() {
  const { open } = useTraining();
  // Something could not be saved because the workout is no longer open here: it has to be said.
  const [lost, setLost] = useState(false);
  // Whether there was one here, and what Hoy is told once it was ended here: if it goes by itself, Hoy says so.
  const had = useRef(false);
  const ended = useRef<Told>(undefined);
  /** Whether something typed is still to be saved. */
  const typing = useRef<() => boolean>(undefined);
  if (open) had.current = true;

  // Said before leaving, even while the text is only waiting to be saved: leaving now would drop it unsaid.
  if (lost || (!open && typing.current?.())) return <Lost />;
  if (!open) return <Navigate to="/" replace state={ended.current !== undefined ? ended.current : had.current ? { closed: true } : null} />;
  // Keyed, so that what is typed for one workout can never be saved on another.
  return (
    <Finish key={open.id} workout={open} typing={typing} onLost={() => setLost(true)} onEnd={(told) => (ended.current = told)} />
  );
}

type FinishProps = {
  workout: Workout;
  typing: RefObject<(() => boolean) | undefined>;
  onLost: () => void;
  onEnd: (told: { saved: string } | null) => void;
};

function Finish({ workout, typing, onLost, onEnd }: FinishProps) {
  const { userId } = useAccount();
  const { update, finish, persisted } = useTraining();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);

  /** False, and said, when it could not be saved. */
  function change(apply: (w: Workout) => Workout) {
    let reached = false;
    const kept = update(workout.id, (w) => {
      reached = true;
      return apply(w);
    });
    // Also false when there was nothing to change, which loses nothing.
    if (!kept && !reached) onLost();
    return kept || reached;
  }
  const note = useNote(workout.note, (text) => change((w) => (w.note === text ? w : { ...w, note: text })));
  typing.current = note.pending;

  useEffect(() => {
    document.querySelector<HTMLElement>('main h1')?.focus();
  }, []);

  const { id, sessionName, feeling } = workout;
  // With nothing noted there is nothing to count as trained.
  const empty = !lastNoted(workout);
  const sets = workout.exercises.reduce((sum, e) => sum + e.done.length, 0);
  const missing = missingSets(workout);
  // A set can arrive while the question is on screen, which then no longer applies.
  if (asking && !empty) setAsking(false);

  function leave(saved?: string) {
    const told = saved ? { saved } : null;
    // Whichever of the two gets there last, this or the way out above, says the same.
    onEnd(told);
    dropTraining(userId);
    void navigate('/', { replace: true, state: { ...told, fromFinish:true } });
  }

  function end() {
    // Before the workout stops being the open one, and takes no more changes.
    if (!note.flush() || !finish(id)) return onLost();
    // Of today it shows on Hoy; of another day, maybe of another week, it has to be said.
    leave(isPast(workout) ? `${sessionName}: ${dayName(workout.date, new Date()).toLowerCase()}` : undefined);
  }

  /** Only while the stored copy still has nothing noted: this screen may not have heard of a set. */
  function drop() {
    let found = false;
    const dropped = update(id, (w) => {
      found = true;
      return lastNoted(w) ? w : { ...w, discarded: true };
    });
    if (dropped) return leave();
    if (!found) onLost();
  }

  return (
    <>
      <main className="screen train">
        <Screen title="Terminar entreno">
          <p className="muted name">{sessionName}</p>
          {!persisted && <SavingWarning />}
          {/* The time runs on until "Listo", which is when the workout ends. */}
          <dl className="card totals">
            <div>
              <dt>{isPast(workout) ? 'Día' : 'Duración'}</dt>
              <dd>
                <WorkoutTime workout={workout} />
              </dd>
            </div>
            <div>
              <dt>Series</dt>
              <dd>{sets}</dd>
            </div>
          </dl>
          <FinishRecords workout={workout}/>
          {empty ? (
            <p className="name">No tiene ninguna serie. Si lo descartas, no cuenta.</p>
          ) : (
            <>
              {missing > 0 && (
                <p className="name">
                  {missing === 1 ? 'Falta 1 serie.' : `Faltan ${missing} series.`} Puedes terminar así o seguir.
                </p>
              )}
              <Options
                label="¿Cómo te sentiste? (opcional)"
                options={FEELINGS}
                value={feeling ?? ''}
                onChange={(value) => change((w) => ({ ...w, feeling: w.feeling === value ? null : value || null }))}
              />
              <div>
                <NoteField label="Nota del entreno" note={note} />
              </div>
            </>
          )}
          <div className="stack">
            <button className="button large" type="button" onClick={empty ? () => setAsking(true) : end}>
              {empty ? 'Descartar entreno' : 'Listo'}
            </button>
            <Link className="button secondary large" to="/entrenar">
              Seguir entrenando
            </Link>
          </div>
        </Screen>
      </main>
      {/* Outside the screen, whose spacing would move the sheet. */}
      {asking && empty && (
        <ConfirmSheet
          title="¿Descartar el entreno?"
          text="No tiene series, así que no quedará guardado."
          action="Descartar"
          onConfirm={drop}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}
