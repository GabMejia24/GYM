import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAccount, useGym } from '@/gym/GymProvider';
import { formatRange, formatWeight } from '@/gym/labels';
import { isRepeatTap } from '@/lib/tap';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { DoneSets, type SetRow } from '@/training/DoneSets';
import {
  type Draft,
  type Problem,
  readReps,
  readWeight,
  shown,
  stepReps,
  stepWeight,
  takesSets,
  valuesFor,
} from '@/training/entry';
import { exerciseOf } from '@/training/exerciseOf';
import { ExerciseStrip } from '@/training/ExerciseStrip';
import { Lost, LOST } from '@/training/Lost';
import { SavingWarning } from '@/training/SavingWarning';
import { SetEditor } from '@/training/SetEditor';
import { MoreSheet } from '@/training/sheets/MoreSheet';
import { lastText, MEASURE_NAME, setText, written } from '@/training/setText';
import { RestBar, WorkoutTime } from '@/training/Timers';
import { useTraining } from '@/training/TrainingProvider';
import type { DoneSet, Workout } from '@/training/types';
import { dropRest, startRest } from '@/training/useRest';
import { type Arrival, placeOf, useTrainState } from '@/training/useTrainState';
import { useWakeLock } from '@/training/useWakeLock';
import { increment, parseWeight, targets, toUnit } from '@/training/weights';
import { addSet, changeSet, isPast, nextExercise, removeSet } from '@/training/workout';
import { Icon } from '@/ui/icons';

const hasSet = (w: Workout, id: string) => w.exercises.some((e) => e.done.some((s) => s.id === id));

export function TrainScreen() {
  const { open } = useTraining();
  // Whether there was one here: if it goes, Hoy says why this screen was left.
  const had = useRef(false);
  const draft = useRef<string | null>(null);
  if (open) had.current = true;
  // A change was refused because the workout is no longer open here: it has to be said before leaving.
  const [lost, setLost] = useState(false);
  // The same, known at once: something typed may be refused just as the screen is being left.
  const unsaved = useRef(false);

  function kept(saved: boolean) {
    unsaved.current = !saved;
    setLost(!saved);
  }

  if (open) return <Training key={open.id} workout={open} draft={draft} lost={lost} onKept={kept} />;
  if (draft.current!==null) return <Lost note={draft.current}/>;
  if (!lost) return <Leave unsaved={unsaved} closed={had.current} />;
  return <Lost />;
}

/**
 * To Hoy, unless leaving the workout's screen found something that could not be saved. It goes from an effect,
 * which runs after those of what is being taken down, such as the last save of a note.
 */
function Leave({ unsaved, closed }: { unsaved: RefObject<boolean>; closed: boolean }) {
  const navigate = useNavigate();
  useEffect(() => {
    if (!unsaved.current) void navigate('/', { replace: true, state: closed ? { closed: true } : null });
  }, [unsaved, closed, navigate]);
  return null;
}

type TrainingProps = {
  draft: RefObject<string|null>;
  workout: Workout;
  /** Whether the last change could not be saved. */
  lost: boolean;
  onKept: (kept: boolean) => void;
};

/** One exercise at a time, where noting a set is one tap. */
function Training({ workout, draft:pendingNote, lost, onKept }: TrainingProps) {
  const { exercises: library, settings } = useGym();
  const { userId } = useAccount();
  const { update, lastTime, persisted, conflict } = useTraining();
  const location = useLocation();
  const navigate = useNavigate();
  const arrival = (location.state ?? {}) as Arrival;
  const asked = !!(arrival.exerciseId || arrival.resume);
  const [state, write, latest] = useTrainState(userId, workout, arrival);

  const [problem, setProblem] = useState<Problem | null>(null);
  const [noted, setNoted] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [more, setMore] = useState(false);
  const tapped = useRef(-Infinity);
  const weightRef = useRef<HTMLInputElement>(null);
  const repsRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  /** The editor about to open takes the focus. */
  const toEditor = useRef(false);
  /** The exercise and sets last painted, to tell when they change. */
  const painted = useRef<string>(null);
  // So that goTo stays the same function, and the strip paints only what changed.
  const workoutRef = useRef(workout);
  workoutRef.current = workout;

  useDocumentTitle(workout.sessionName);
  useWakeLock();

  // In braces: newer browsers answer a promise, which React would take for the clean-up.
  useEffect(() => {
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
    // Coming back to sets already done, such as after a reload, the one at hand can be under the bottom bar.
    if (current?.done.length) editorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  // What Hoy asked to open is for this time only, not for the next reload.
  useEffect(() => {
    if (asked) void navigate('.', { replace: true, state: null });
  }, [asked, navigate]);
  useEffect(() => {
    if (problem) (problem.field === 'weight' ? weightRef : repsRef).current?.focus();
  }, [problem]);

  const current = workout.exercises[placeOf(workout, state)];

  // After noting or moving, the set at hand can be under the bottom bar.
  useEffect(() => {
    const now = current ? `${current.id}:${current.done.length}` : '';
    if (painted.current !== null && painted.current !== now) {
      editorRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
    painted.current = now;
  });
  useEffect(() => {
    if (toEditor.current) editorRef.current?.querySelector('h2')?.focus();
    toEditor.current = false;
  }, [state.correcting]);

  const toMain = () => mainRef.current?.focus({ preventScroll: true });
  const nameOf = (id: string) => exerciseOf(library, workout.exercises.find((e) => e.exerciseId === id)!).name;

  const goTo = useCallback(
    (id: string) => {
      setProblem(null);
      setSaid('');
      write((s) => ({ ...s, id, place: placeOf(workoutRef.current, { id, place: s.place }) }));
    },
    [write],
  );
  const correct = useCallback(
    (id: string) => {
      setProblem(null);
      toEditor.current = true;
      write((s) => ({ ...s, correcting: id }));
    },
    [write],
  );

  if (!current) {
    return (
      <main className="screen train">
        <h1 ref={headingRef} tabIndex={-1}>
          {workout.sessionName}
        </h1>
        <p className="muted">Este entreno no tiene ejercicios.</p>
        <Link className="button large" to="/entrenar/terminar">
          Terminar
        </Link>
      </main>
    );
  }

  const exercise = exerciseOf(library, current);
  const { unit } = settings;
  const last = lastTime(exercise.id);
  const comparable = last?.measure === exercise.measure ? last : undefined;
  const plan = targets(current, exercise, last, unit, workout.deload);
  const draft = state.drafts[current.id] ?? {};
  const pending = takesSets(current);
  const next = nextExercise(workout, current.id);
  const corrected = current.done.find((s) => s.id === state.correcting);
  const measure = MEASURE_NAME[current.measure];
  const perSide = current.perSide ? ' por lado' : '';
  const goal = `Meta: ${formatRange(current.repsMin, current.repsMax)}${current.measure === 'reps' ? '' : ` ${measure}`}${perSide}`;

  const weightOf = (set: DoneSet) => (set.weight === null ? '' : written(toUnit(set.weight, set.unit, unit)));
  const textOf = (weight: string, reps: string) => setText(weight, reps, exercise, unit, current.measure);
  /** The fields of a set being corrected: what was typed over what it has. */
  const correctionOf = (set: DoneSet, typed: Draft = {}) => ({
    weight: typed.weight === undefined ? weightOf(set) : shown(typed.weight, typed.unit ?? unit, unit),
    reps: typed.reps ?? String(set.reps),
  });

  /** Keeps what is typed, going by what is there at that moment, so two taps count. */
  function type(change: (draft: Draft, shown: { weight: string; reps: string }) => Draft) {
    setProblem(null);
    write((s) => {
      const typed = s.drafts[current!.id] ?? {};
      const before = valuesFor(current!, plan.sets, unit, typed, current!.done.length);
      return { ...s, drafts: { ...s.drafts, [current!.id]: change(typed, before) } };
    });
  }

  function correctField(field: 'weight' | 'reps', change: (shown: string) => string) {
    setProblem(null);
    write((s) => {
      const typed = s.corrections[corrected!.id] ?? {};
      const next = change(correctionOf(corrected!, typed)[field]);
      const edit = field === 'weight' ? { weight: next, unit } : { reps: next };
      return { ...s, corrections: { ...s.corrections, [corrected!.id]: { ...typed, ...edit } } };
    });
  }

  /** The two fields of the set being noted or corrected. */
  function fields(values: { weight: string; reps: string }) {
    const bare = exercise.equipment === 'bodyweight';
    const units = unit === 'kg' ? 'kilos' : 'libras';
    const step = increment(unit, exercise.isBasic);
    const setWeight = (change: (shown: string) => string) =>
      corrected
        ? correctField('weight', change)
        : type((typed, shown) => ({ ...typed, weight: change(shown.weight), unit }));
    const setReps = (change: (shown: string) => string) =>
      corrected ? correctField('reps', change) : type((typed, shown) => ({ ...typed, reps: change(shown.reps) }));

    return {
      weight: {
        value: values.weight,
        name: bare ? `Lastre en ${units}, opcional` : `Peso en ${units}`,
        caption: bare ? `${units} de lastre, opcional` : units,
        noun: 'peso',
        inputRef: weightRef,
        onType: (text: string) => setWeight(() => text),
        onStep: (direction: 1 | -1) => setWeight((shown) => stepWeight(shown, direction * step)),
      },
      reps: {
        value: values.reps,
        name: `${measure[0]!.toUpperCase()}${measure.slice(1)}${perSide}`,
        caption: `${measure}${perSide}`,
        noun: measure,
        inputRef: repsRef,
        onType: (text: string) => setReps(() => text),
        onStep: (direction: 1 | -1) => setReps((shown) => stepReps(shown, direction)),
      },
    };
  }

  /**
   * False when nothing was saved; said when that is because the workout is no longer the open one. `refused`
   * is then called, and not when there was nothing to change.
   */
  function change(apply: (w: Workout) => Workout, refused?: () => void) {
    let reached = false;
    const kept = update(workout.id, (w) => {
      reached = true;
      return apply(w);
    });
    // Also false when there was nothing to change, which loses nothing.
    onKept(kept || reached);
    if (!kept && !reached) refused?.();
    return kept;
  }

  function note() {
    const id = current!.id;
    const typed = latest.current.drafts[id] ?? {};
    const set = { id: crypto.randomUUID(), rir: null, doneAt: new Date().toISOString() };
    let wrong: Problem | undefined;
    let after: Workout | undefined;
    const kept = change((w) => {
      const found = w.exercises.find((e) => e.id === id);
      if (!found || !takesSets(found)) return w;
      const values = valuesFor(found, targets(found, exercise, last, unit, w.deload).sets, unit, typed, found.done.length);
      const weight = readWeight(values.weight, exercise);
      if ('field' in weight) return ((wrong = weight), w);
      const reps = readReps(values.reps, found.measure);
      if ('field' in reps) return ((wrong = reps), w);
      after = addSet(w, id, { ...set, ...(values.kept ?? { weight: weight.weight, unit }), reps: reps.reps });
      return after;
    });
    if (wrong) return setProblem(wrong);
    if (!kept || !after) return;

    const done = after.exercises.find((e) => e.id === id)!;
    const following = nextExercise(after, id);
    // One checked off takes its sets too, so it is stayed on until it has them all.
    const more = takesSets(done);
    // With everything done there is nothing to rest for, nor when it was done another day.
    if ((more || following) && !isPast(after)) startRest(userId, done.restSeconds);
    else dropRest(userId);
    navigator.vibrate?.(20);

    const moves = !more && following;
    write((s) => {
      const { [id]: _, ...drafts } = s.drafts;
      return moves ? { ...s, id: following, place: placeOf(after!, { id: following, place: 0 }), drafts } : { ...s, drafts };
    });
    setProblem(null);
    setNoted(set.id);
    const sentence = `Serie ${done.done.length} de ${done.sets} guardada.`;
    const sequel = moves ? ` Sigue: ${nameOf(after.exercises.find((e) => e.id === following)!.exerciseId)}.` : '';
    setSaid(sentence + sequel);
  }

  /** Onto one that was not there a moment ago, so it is placed by the workout as it is now. */
  function show(after: Workout, id: string, at: number) {
    // The second tap of a double one lands on the main button, which is under the sheet.
    tapped.current = at;
    setProblem(null);
    write((s) => ({ ...s, id, place: placeOf(after, { id, place: s.place }), correcting: null }));
    setMore(false);
  }

  function added(after: Workout, id: string, at: number) {
    show(after, id, at);
    setSaid(`Ahora: ${exerciseOf(library, after.exercises.find((e) => e.id === id)!).name}.`);
  }

  function skipped(after: Workout, skip: boolean, at: number) {
    const id = current!.id;
    const following = skip ? nextExercise(after, id) : null;
    // With nothing left to do there is nothing to rest for.
    if (skip && !following) dropRest(userId);
    show(after, following ?? id, at);
    const sentence = skip ? `${exercise.name} saltado.` : `${exercise.name} ya no está saltado.`;
    const sequel = following
      ? ` Sigue: ${exerciseOf(library, after.exercises.find((e) => e.id === following)!).name}.`
      : '';
    setSaid(sentence + sequel);
  }

  /**
   * The weight on the bar for the set at hand: of the one corrected, the one to do, or else the last one done.
   * Undefined when there is none of those.
   */
  function weightAtHand() {
    const last = current!.done.at(-1);
    const text = corrected
      ? correctionOf(corrected, state.corrections[corrected.id]).weight
      : pending
        ? valuesFor(current!, plan.sets, unit, draft, current!.done.length).weight
        : last && weightOf(last);
    if (text === undefined) return undefined;
    const found = parseWeight(text);
    return typeof found === 'number' ? found : null;
  }

  function closeCorrection(sentence: string) {
    write((s) => {
      const { [corrected!.id]: _, ...corrections } = s.corrections;
      return { ...s, correcting: null, corrections };
    });
    setProblem(null);
    setSaid(sentence);
  }

  function saveCorrection() {
    const set = corrected!;
    const values = correctionOf(set, latest.current.corrections[set.id]);
    const changed: Parameters<typeof changeSet>[2] = {};
    // Only what was changed: a set shown in the other unit keeps the one it was written in.
    if (values.weight !== weightOf(set)) {
      const read = readWeight(values.weight, exercise);
      if ('field' in read) return setProblem(read);
      Object.assign(changed, { weight: read.weight, unit });
    }
    if (values.reps !== String(set.reps)) {
      const read = readReps(values.reps, current!.measure);
      if ('field' in read) return setProblem(read);
      changed.reps = read.reps;
    }
    let refused = false;
    let there = false;
    change(
      (w) => {
        there = hasSet(w, set.id);
        return changeSet(w, set.id, changed);
      },
      () => (refused = true),
    );
    // Refused, what was typed stays where it is.
    if (refused) return setSaid('');
    // Removed elsewhere meanwhile, there is nothing to tell.
    closeCorrection(there ? 'Serie corregida.' : '');
  }

  function remove() {
    let refused = false;
    let there = false;
    change(
      (w) => {
        there = hasSet(w, corrected!.id);
        return removeSet(w, corrected!.id);
      },
      () => (refused = true),
    );
    if (refused) return setSaid('');
    closeCorrection(there ? 'Serie quitada.' : '');
    toMain();
  }

  const main = corrected
    ? { label: 'Guardar cambio', run: saveCorrection }
    : pending
      ? { label: 'Serie hecha', run: note }
      : next
        ? { label: 'Siguiente ejercicio', run: () => goTo(next) }
        : { label: 'Terminar sesión', run: () => void navigate('/entrenar/terminar') };

  function tapMain(at: number) {
    if (isRepeatTap(at, tapped.current)) return;
    tapped.current = at;
    main.run();
  }

  const planned = Math.max(current.sets, current.done.length);
  const rows: SetRow[] = current.done.map((set, i) => {
    if (set.id !== corrected?.id) return { id: set.id, state: 'done', text: textOf(weightOf(set), String(set.reps)) };
    const values = correctionOf(set, state.corrections[set.id]);
    return {
      id: set.id,
      state: 'now',
      editor: (
        <SetEditor
          ref={editorRef}
          title={`Serie ${i + 1} de ${planned}`}
          goal={goal}
          problem={problem}
          onEnter={toMain}
          {...fields(values)}
        >
          <button className="button secondary" type="button" onClick={remove}>
            Quitar esta serie
          </button>
        </SetEditor>
      ),
    };
  });
  for (let i = current.done.length; pending && i < current.sets; i++) {
    const values = valuesFor(current, plan.sets, unit, draft, i);
    const id = `next-${i}`;
    if (i > current.done.length || corrected) {
      // What is not a weight is not said of the sets to come.
      const bad = parseWeight(values.weight) === 'invalid';
      const weight = bad ? valuesFor(current, plan.sets, unit, {}, i).weight : values.weight;
      rows.push({ id, state: 'todo', text: textOf(weight, values.reps) });
    } else {
      const title = `Serie ${i + 1} de ${planned}`;
      const editor = (
        <SetEditor
          ref={editorRef}
          title={title}
          goal={goal}
          problem={problem}
          onEnter={toMain}
          {...fields(values)}
        />
      );
      rows.push({ id, state: 'now', editor });
    }
  }

  return (
    <main
      className="screen train"
      // A held Enter is one press, not one set after another.
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.repeat) event.preventDefault();
      }}
    >
      <header className="train-head">
        <Link className="round" to="/" aria-label="Volver a Hoy">
          <Icon name="close" />
        </Link>
        <p className="session">
          <b>{workout.sessionName}</b> <WorkoutTime workout={workout} />
        </p>
        <Link className="button secondary" to="/entrenar/terminar">
          Terminar
        </Link>
      </header>

      {!persisted && <SavingWarning />}
      {lost && (
        <p className="message" role="alert">
          {LOST}
        </p>
      )}
      {conflict.some((c) => c.doc.kind === 'workout' && c.doc.id === workout.id) && (
        <p className="message" role="alert">
          Este entreno no se está enviando. Míralo en Hoy.
        </p>
      )}

      <ExerciseStrip exercises={workout.exercises} nameOf={nameOf} current={current.id} onSelect={goTo} />

      {/* Keyed, so that another exercise comes in from the side. */}
      <section className="exercise" key={current.id}>
        <div>
          <div className="exercise-head">
            <h1 ref={headingRef} tabIndex={-1}>
              {exercise.name}
            </h1>
            <button className="button secondary" type="button" onClick={() => setMore(true)}>
              Más
            </button>
          </div>
          <p className="muted">
            {plan.raised && `${isPast(workout) ? 'Subes' : 'Hoy subes'} a ${formatWeight(plan.sets[0]!.weight!, unit)}. `}
            {comparable?.done.length
              ? `Última vez: ${lastText(comparable.done, exercise, unit)}`
              : exercise.equipment === 'bodyweight'
                ? 'Primera vez.'
                : 'Primera vez: pon el peso con el que empiezas.'}
          </p>
          {current.skipped && <p className="name">Saltado hoy.</p>}
          {!current.skipped && current.checkedAt && current.done.length < current.sets && (
            <p className="name">Marcado como hecho. Puedes anotar sus series.</p>
          )}
        </div>
        <DoneSets rows={rows} noted={noted} onCorrect={correct} />
      </section>

      {more && (
        <MoreSheet
          draft={pendingNote}
          workout={workout}
          current={current}
          exercise={exercise}
          weight={weightAtHand()}
          change={change}
          onNew={added}
          onSkip={skipped}
          onClose={() => setMore(false)}
        />
      )}

      <p className="sr" role="status">
        {said}
      </p>

      <div className="foot">
        <RestBar onSkip={toMain} />
        <button
          ref={mainRef}
          className="button large main-action"
          type="button"
          onClick={(event) => tapMain(event.timeStamp)}
        >
          {main.label}
        </button>
      </div>
    </main>
  );
}
