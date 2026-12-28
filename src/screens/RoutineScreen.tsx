import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ErrorText } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import { bySpanishName, EQUIPMENT_LABEL, MUSCLE_LABEL, searchExercises } from '@/gym/labels';
import { daysOf, type Weekday, WEEKDAYS } from '@/gym/plan';
import { DaySheet } from '@/gym/sheets/DaySheet';
import { ExerciseSheet } from '@/gym/sheets/ExerciseSheet';
import type { Exercise, Session } from '@/gym/types';
import { useSave } from '@/gym/useSave';
import { Screen } from '@/screens/Screen';

export function RoutineScreen() {
  // In the address, so that Back returns to the other view.
  const exercises = useSearchParams()[0].get('ver') === 'ejercicios';

  return (
    <Screen title="Rutina">
      <div className="seg" role="group" aria-label="Vista">
        <Link to="/rutina" aria-current={exercises ? undefined : 'page'}>
          Semana
        </Link>
        <Link to="/rutina?ver=ejercicios" aria-current={exercises ? 'page' : undefined}>
          Ejercicios
        </Link>
      </div>
      {exercises ? <Exercises /> : <WeekView />}
    </Screen>
  );
}

function WeekView() {
  const { week, sessions } = useGym();
  const navigate = useNavigate();
  /** The empty day being filled. */
  const [filling, setFilling] = useState<Weekday | null>(null);
  const openSession = (sessionId: string, day: Weekday) => void navigate(`/rutina/${sessionId}?dia=${day}`);
  const loose = sessions.filter((session) => !daysOf(week, session.id).length).sort(bySpanishName);
  const summary = ({ items, optional }: Session) =>
    [`${items.length} ${items.length === 1 ? 'ejercicio' : 'ejercicios'}`, optional && 'Opcional']
      .filter(Boolean)
      .join(' · ');

  return (
    <>
      <div className="card list">
        <ul className="rows">
          {WEEKDAYS.map(({ weekday, name }) => {
            const session = sessions.find((s) => s.id === week[weekday]);
            return (
              <li key={weekday}>
                <button
                  className="pick what"
                  type="button"
                  onClick={() => (session ? openSession(session.id, weekday) : setFilling(weekday))}
                >
                  <span className="name">{name}</span>
                  <small>{session ? `${session.name} · ${summary(session)}` : 'Descanso'}</small>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {loose.length > 0 && (
        <>
          <h2 className="group">Sin día</h2>
          <div className="card list">
            <ul className="rows">
              {loose.map((session) => (
                <li key={session.id}>
                  <button className="pick what" type="button" onClick={() => void navigate(`/rutina/${session.id}`)}>
                    <span className="name">{session.name}</span>
                    <small>{summary(session)}</small>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      {filling && (
        <DaySheet
          weekday={filling}
          onClose={() => setFilling(null)}
          onSet={(sessionId, created) => {
            setFilling(null);
            // A new one is empty: on to filling it.
            if (created && sessionId) openSession(sessionId, filling);
          }}
        />
      )}
    </>
  );
}

const about = (exercise: Exercise) =>
  [MUSCLE_LABEL[exercise.muscle], EQUIPMENT_LABEL[exercise.equipment], exercise.custom && 'creado por ti']
    .filter(Boolean)
    .join(' · ');

function Exercises() {
  const { exercises } = useGym();
  const [text, setText] = useState('');
  /** The sheet on screen: an exercise, or a new one with a suggested name. */
  const [open, setOpen] = useState<{ exercise?: Exercise; name?: string } | null>(null);
  const found = searchExercises(exercises, text);
  const typed = text.trim();

  return (
    <>
      <div className="stack">
        <button className="button large" type="button" onClick={() => setOpen({})}>
          Crear ejercicio
        </button>
        <input
          className="search"
          type="search"
          aria-label="Buscar ejercicio"
          placeholder="Buscar por nombre o músculo"
          // It can become the name of a new exercise.
          maxLength={60}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="card list">
          {found.length > 0 ? (
            <ul className="rows">
              {found.map((exercise) => (
                <li key={exercise.id}>
                  <button className="pick what" type="button" onClick={() => setOpen({ exercise })}>
                    <span className="name">{exercise.name}</span>
                    <small>{about(exercise)}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="none">
              <p className="empty">{typed ? 'No hay ninguno con ese nombre.' : 'No tienes ejercicios activos.'}</p>
              {typed && (
                <button className="link" type="button" onClick={() => setOpen({ name: typed })}>
                  Crear «{typed}»
                </button>
              )}
            </div>
          )}
        </div>
        <Archived />
      </div>
      {open && <ExerciseSheet {...open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Archived() {
  const { exercises } = useGym();
  const [shown, setShown] = useState(false);
  const { busy, error, save } = useSave();
  const archived = exercises.filter((e) => e.archived).sort(bySpanishName);
  if (!archived.length) return null;

  // The row goes with its button, so the focus goes to the heading.
  const restore = (id: string) =>
    void save(
      (api) => api.archiveExercise(id, false),
      () => document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true }),
    );

  return (
    <>
      <button className="link more" type="button" aria-expanded={shown} onClick={() => setShown(!shown)}>
        Archivados ({archived.length})
      </button>
      {shown && (
        <div className="card list">
          <ul className="rows">
            {archived.map((exercise) => (
              <li key={exercise.id}>
                <span className="what">
                  <span className="name">{exercise.name}</span>
                  <small>{about(exercise)}</small>
                </span>
                <button
                  className="button secondary"
                  type="button"
                  disabled={busy}
                  aria-label={`Recuperar ${exercise.name}`}
                  onClick={() => restore(exercise.id)}
                >
                  Recuperar
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </>
  );
}
