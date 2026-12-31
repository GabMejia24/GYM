import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useGym } from '@/gym/GymProvider';
import { describeItem, formatWeight, restNote } from '@/gym/labels';
import { type Weekday, WEEKDAYS, weekdayOf } from '@/gym/plan';
import type { Exercise, Session } from '@/gym/types';
import { useToday } from '@/gym/useToday';
import { isRepeatTap } from '@/lib/tap';
import { Elsewhere, Forgotten, isForgotten } from '@/screens/openWorkouts';
import { PastWorkoutSheet } from '@/screens/PastWorkoutSheet';
import { Screen } from '@/screens/Screen';
import { dayName } from '@/training/days';
import { DeloadCard } from '@/training/DeloadCard';
import { exerciseOf } from '@/training/exerciseOf';
import { StepsCard } from '@/training/StepsCard';
import { useTraining } from '@/training/TrainingProvider';
import type { Workout, WorkoutExercise } from '@/training/types';
import { useDoneToday, useFinished } from '@/training/useFinished';
import { useNow } from '@/training/useNow';
import { targets, toUnit } from '@/training/weights';
import {
  checkExercise,
  deloadSets,
  exerciseUpNext,
  isDone,
  isPast,
  localDate,
  needsWeight,
  uncheckExercise,
  weightFor,
} from '@/training/workout';
import { Icon } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';

export function TodayScreen() {
  const { week, sessions } = useGym();
  const { open, elsewhere, conflict } = useTraining();
  const finished = useFinished();
  const today = useToday();
  const now = useNow();
  const weekday = weekdayOf(today);
  const todayDate = localDate(today);
  const sessionOf = (day: Weekday) => sessions.find((session) => session.id === week[day]);
  const date = today.toLocaleDateString('es', { day: 'numeric', month: 'long' });
  const done = new Set(finished.map((workout) => workout.date));
  const dateOf = (day: Weekday) =>
    localDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - weekday + day));

  /** Picked instead of the planned one, for the day it was picked on. */
  const [chosen, setChosen] = useState<{ id: string; date: string }>();
  const [choosing, setChoosing] = useState(false);
  // On the clock of the events, to compare with the time stamp of a tap.
  const [shownAt] = useState(() => new Event('shown').timeStamp);
  const shown = sessions.find((s) => chosen?.date === todayDate && s.id === chosen.id) ?? sessionOf(weekday);
  const check = useCheck(shown);
  const { closed, saved, fromFinish } = useArrival();
  const toggle = (place:number,at:number)=>{
    if(!fromFinish || !isRepeatTap(at,shownAt)) check(place,at);
  };
  const [past, setPast] = useState(false);

  const forgotten = open && isForgotten(open, now);
  // One with something refused here is told of by its notice, with its ways out.
  const other = elsewhere && !conflict.some((c) => c.doc.id === elsewhere.id) ? elsewhere : null;

  const settings = (
    <Link className="round" to="/ajustes" aria-label="Ajustes">
      <Icon name="navAjustes" />
    </Link>
  );

  return (
    <Screen title="Hoy" aside={settings}>
      <p className="date">
        {WEEKDAYS[weekday - 1]!.name}, {date}
      </p>
      <ul className="week" aria-label="Tu semana">
        {WEEKDAYS.map((day) => {
          const planned = sessionOf(day.weekday);
          const isToday = day.weekday === weekday;
          const trained = done.has(dateOf(day.weekday));
          return (
            <li key={day.weekday} aria-current={isToday ? 'date' : undefined}>
              <i
                className={trained ? 'done' : planned ? 'planned' : undefined}
                role="img"
                aria-label={`${day.name}${isToday ? ', hoy' : ''}: ${planned?.name ?? 'descanso'}${trained ? ', entrenado' : ''}`}
              />
              <span aria-hidden="true">{day.short}</span>
            </li>
          );
        })}
      </ul>
      {closed && (
        <p className="card notice name" role="alert">
          El entreno se terminó o siguió en otro dispositivo.
        </p>
      )}
      {saved && (
        <p className="card notice name" role="status">
          Entreno guardado. {saved}.
        </p>
      )}
      {other && <Elsewhere workout={other} />}
      {!open && <DeloadCard />}
      {open && forgotten ? (
        <Forgotten workout={open} />
      ) : open || shown ? (
        // One card before and after the first check, so that the tapped check stays where the focus is.
        <SessionCard
          workout={open ?? undefined}
          session={open ? undefined : shown}
          weekday={shown && shown.id === week[weekday] ? weekday : undefined}
          again={!!shown && finished.some((w) => w.date === todayDate && w.sessionId === shown.id)}
          onChoose={() => setChoosing(true)}
          onToggle={toggle}
          shownAt={shownAt}
        />
      ) : !Object.keys(week).length ? (
        <div className="card">
          <p>Todavía no has puesto sesiones en tu semana.</p>
          <Link className="button large" to="/rutina">
            Armar mi rutina
          </Link>
        </div>
      ) : (
        <div className="card">
          <h2>Descanso</h2>
          <p className="muted">Hoy no toca entrenar.</p>
          {sessions.length > 0 && (
            <button className="button secondary large" type="button" onClick={() => setChoosing(true)}>
              Elegir una sesión
            </button>
          )}
        </div>
      )}
      {!open && sessions.some((s) => s.items.length) && (
        <div className="quiet past">
          <button className="link" type="button" onClick={() => setPast(true)}>
            Anotar un día anterior
          </button>
        </div>
      )}
      <StepsCard />
      {past && <PastWorkoutSheet onClose={() => setPast(false)} />}
      {choosing && (
        <Sheet title="Elegir sesión" onClose={() => setChoosing(false)}>
          <ul className="rows">
            {sessions.map((session) => (
              <li key={session.id}>
                <button
                  className="pick"
                  type="button"
                  onClick={() => {
                    setChosen({ id: session.id, date: todayDate });
                    setChoosing(false);
                  }}
                >
                  <span className="name">{session.name}</span>
                  <small className="muted">
                    {session.items.length} {session.items.length === 1 ? 'ejercicio' : 'ejercicios'}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </Screen>
  );
}

/**
 * What the screen before has to say, on this arrival only: that its workout went, or that one of another
 * day was saved.
 */
function useArrival() {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as { closed?: boolean; saved?: string; fromFinish?:boolean } | null;
  const sent = !!(state?.fromFinish || state?.closed || state?.saved);
  const [arrival] = useState({ fromFinish:!!state?.fromFinish, closed: !!state?.closed, saved: state?.saved });

  useEffect(() => {
    if (sent) void navigate('.', { replace: true, state: null });
  }, [sent, navigate]);

  return arrival;
}

/**
 * Checks and unchecks the exercise in a place of the list: of the open workout, or else of the session
 * shown, which the first check starts.
 */
function useCheck(shown: Session | undefined) {
  const { exercises, settings } = useGym();
  const { open, start, update, lastTime } = useTraining();
  // By place in the list, which stays where it is when the workout starts.
  const tapped = useRef(new Map<number, number>());

  function check(w: Workout, e: WorkoutExercise) {
    const exercise = exerciseOf(exercises, e);
    const { sets } = targets(e, exercise, lastTime(exercise.id), settings.unit, w.deload);
    // With no weight where one is needed, there are no sets to make up.
    const unknown =
      needsWeight(exercise) &&
      sets.some((_, i) => i >= e.done.length && weightFor(e, sets, i, settings.unit).weight === null);
    return checkExercise(w, e.id, unknown ? [] : sets, settings.unit, new Date());
  }

  return (place: number, at: number) => {
    if (isRepeatTap(at, tapped.current.get(place))) return;
    tapped.current.set(place, at);

    if (open) {
      const { id, checkedAt } = open.exercises[place]!;
      update(open.id, (w) => {
        if (checkedAt) return uncheckExercise(w, id);
        const found = w.exercises.find((e) => e.id === id);
        return found ? check(w, found) : w;
      });
      return;
    }
    const workoutId = shown && start(shown.id);
    if (!workoutId) return;
    update(workoutId, (w) => {
      const found = w.exercises[place];
      // Another session's, if one was started meanwhile such as in another tab.
      return found && w.sessionId === shown.id ? check(w, found) : w;
    });
  };
}

type CardProps = {
  /** The open workout; without one, the session shown. */
  workout?: Workout;
  session?: Session;
  /** The day, when the session is the one planned for it. */
  weekday: Weekday | undefined;
  /** The session was already finished today. */
  again: boolean;
  onChoose: () => void;
  onToggle: (place: number, at: number) => void;
  /** When Hoy appeared. */
  shownAt: number;
};

/** The exercises of an open workout are its own, which an edit of the routine does not change. */
function SessionCard({ workout, session, weekday, again, onChoose, onToggle, shownAt }: CardProps) {
  const { exercises, settings } = useGym();
  const { start, lastTime, deloadOn } = useTraining();
  const finished = useFinished();
  const today = localDate(useToday());
  const deload = workout ? !!workout.deload : deloadOn(today);
  const doneToday = useDoneToday(session?.id ?? '');
  const navigate = useNavigate();
  const counted = workout?.exercises.filter((e) => !e.skipped) ?? [];
  const all = counted.length > 0 && counted.every(isDone);
  const next = workout && exerciseUpNext(workout);
  // What was completed today, going by what is on the phone or by the last time of the exercise.
  const wasDone = (id: string) => {
    const last = lastTime(id);
    // A deload is no last time, so once sent only its session is known.
    const light = finished.some((w) => w.deload && w.date === today && w.sessionId === session?.id);
    return light || doneToday.has(id) || (last?.date === today && last.done.length >= last.sets);
  };
  // Without the items of a missing exercise, as a workout started from them is.
  const planned = (session?.items ?? []).flatMap((item) => {
    const exercise = exercises.find((e) => e.id === item.exerciseId);
    const sets = deload ? deloadSets(item.sets) : item.sets;
    return exercise ? [{ exercise, plan: { ...item, sets }, performed: undefined }] : [];
  });
  const rows = workout
    ? workout.exercises.map((e) => ({
        exercise: exerciseOf(exercises, e),
        // Only a rest of its own is said, as in the routine.
        plan: { ...e, restSeconds: e.restSeconds === settings.restSeconds ? null : e.restSeconds },
        performed: e,
      }))
    : planned;

  return (
    <div className="card">
      <div className="title-line">
        <h2 className="name">{workout?.sessionName ?? session!.name}</h2>
        {workout ? (
          <span className="muted">
            {isPast(workout) && `${dayName(workout.date, new Date())} · `}
            {workout.deload && 'Descarga · '}Sin terminar
          </span>
        ) : (
          session!.optional && <span className="muted">Opcional</span>
        )}
      </div>
      {rows.length ? (
        <ul className="rows checks" aria-label="Ejercicios de hoy">
          {rows.map((row, place) => (
            // By place, which is the same before and after the workout starts.
            <ExerciseRow
              key={place}
              {...row}
              hold={deload}
              next={!!row.performed && row.performed.id === next}
              finished={!workout && again ? wasDone(row.exercise.id) : undefined}
              onToggle={(at) => onToggle(place, at)}
            />
          ))}
        </ul>
      ) : (
        <p className="empty none">Todavía no tiene ejercicios.</p>
      )}
      {workout ? (
        <Link
          className="button large main-action"
          to="/entrenar"
          state={{ resume: true }}
          onClick={(event) => {
            if (isRepeatTap(event.timeStamp, shownAt)) event.preventDefault();
          }}
        >
          {all ? 'Terminar entreno' : 'Continuar'}
        </Link>
      ) : (
        <>
          {rows.length > 0 && (
            <button
              className="button large main-action"
              type="button"
              onClick={(event) => {
                // The second tap of a double one on the screen before, such as on "Listo".
                if (isRepeatTap(event.timeStamp, shownAt)) return;
                if (start(session!.id)) void navigate('/entrenar');
              }}
            >
              {again ? 'Entrenar otra vez' : 'Empezar'}
            </button>
          )}
          <div className="quiet">
            <button className="link" type="button" onClick={onChoose}>
              Elegir otra sesión
            </button>
            <Link className="link" to={`/rutina/${session!.id}${weekday ? `?dia=${weekday}` : ''}`}>
              Editar sesión
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

type RowProps = {
  exercise: Exercise;
  plan: { sets: number; repsMin: number; repsMax: number; restSeconds: number | null };
  /** As it is in the open workout. */
  performed?: WorkoutExercise;
  /** In a deload the weight never goes up. */
  hold: boolean;
  next?: boolean;
  /** With today's session finished there is no check: only whether it was done. */
  finished?: boolean;
  /** With when it was tapped. */
  onToggle: (at: number) => void;
};

function ExerciseRow({ exercise, plan, performed, hold, next, finished, onToggle }: RowProps) {
  const done = finished ?? (!!performed && isDone(performed));
  const sets = performed?.done.length ?? 0;
  // Completed by its sets: unchecking would have nothing to take back, so it opens in training.
  const bySets = !!performed && done && !performed.checkedAt;
  const content = (check: ReactNode) => (
    <>
      {check}
      <span className="what">
        <span className="name">{exercise.name}</span>
        <small>
          {describeItem(plan, exercise)}
          {restNote(plan.restSeconds)}
          {performed?.skipped ? ' · saltado' : !done && sets > 0 && ` · ${sets} de ${plan.sets} hechas`}
        </small>
      </span>
      <Load exercise={exercise} plan={plan} performed={performed} hold={hold} />
    </>
  );

  return (
    <li className={done ? 'done' : next ? 'next' : undefined} aria-current={next ? 'step' : undefined}>
      {finished !== undefined ? (
        content(
          <span className={finished ? 'tick on mark' : 'mark'}>
            {finished && <span className="sr">Hecho</span>}
          </span>,
        )
      ) : bySets ? (
        <Link
          className="opens"
          to="/entrenar"
          state={{ exerciseId: performed.id }}
          aria-label={`${exercise.name}: hecho. Ver en entrenar`}
        >
          {content(<span className="tick on" aria-hidden="true" />)}
        </Link>
      ) : (
        content(
          <button
            className="toggle"
            type="button"
            role="checkbox"
            aria-checked={done}
            aria-label={`Marcar ${exercise.name} como hecho`}
            disabled={performed?.skipped}
            onClick={(event) => onToggle(event.timeStamp)}
          >
            <span className={done ? 'tick on' : 'tick'} />
          </button>,
        )
      )}
    </li>
  );
}

/** The weight of its last set, or the one the first will start with, going by the last time. */
function Load({ exercise, plan, performed, hold }: Pick<RowProps, 'exercise' | 'plan' | 'performed' | 'hold'>) {
  const { settings } = useGym();
  const { lastTime } = useTraining();
  const last = lastTime(exercise.id);
  const set = performed?.done.at(-1);
  const target = targets(plan, exercise, last, settings.unit, hold);
  const noted = set && set.weight !== null ? toUnit(set.weight, set.unit, settings.unit) : null;
  const weight = set ? noted : target.sets[0]!.weight;
  // With the body alone, no weight is nothing to say.
  const bare = weight === 0 && !needsWeight(exercise);

  return (
    <span className="load">
      {!set && last?.measure !== exercise.measure ? (
        <span className="muted">Nuevo</span>
      ) : (
        weight !== null && !bare && formatWeight(weight, settings.unit)
      )}
      {!set && target.raised && <small>Subes peso</small>}
    </span>
  );
}
