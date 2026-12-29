import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { Check, Stepper } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import { describeItem, restNote } from '@/gym/labels';
import { FULL_SESSION, MAX_ITEMS, newItem, sharedNotice, type Weekday, WEEKDAYS } from '@/gym/plan';
import { SaveState } from '@/gym/SaveState';
import { ArchiveSessionSheet } from '@/gym/sheets/ArchiveSessionSheet';
import { DaySheet } from '@/gym/sheets/DaySheet';
import { ItemSheet } from '@/gym/sheets/ItemSheet';
import { PickExerciseSheet } from '@/gym/sheets/PickExerciseSheet';
import { RenameSheet } from '@/gym/sheets/RenameSheet';
import type { Session, SessionItem } from '@/gym/types';
import { reordered, useReorder } from '@/gym/useReorder';
import { useSessionDraft } from '@/gym/useSessionDraft';
import { Screen } from '@/screens/Screen';

const MAX_SETS = 10;

export function SessionScreen() {
  const { sessionId } = useParams();
  const session = useGym().sessions.find((s) => s.id === sessionId);
  // Archived, here or on another device.
  if (!session) return <Navigate to="/rutina" replace />;
  return <Editor key={session.id} session={session} />;
}

/** The day the screen was opened from, while that day still has this session. */
function useOpenedDay(sessionId: string): Weekday | undefined {
  const day = Number(useSearchParams()[0].get('dia')) as Weekday;
  return useGym().week[day] === sessionId ? day : undefined;
}

function Editor({ session }: { session: Session }) {
  const { exercises, week } = useGym();
  const { change, ...state } = useSessionDraft(session);
  const { draft } = state;
  const day = useOpenedDay(session.id);
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<'pick' | 'rename' | 'archive' | null>(null);
  // Apart, and with its day: saving it takes the session off that day before the sheet hears.
  const [changingDay, setChangingDay] = useState<Weekday>();
  /** The item whose sheet is open. */
  const [openId, setOpenId] = useState('');
  const [removed, setRemoved] = useState<{ item: SessionItem; index: number; name: string } | null>(null);
  /** The id of what takes the focus once it is on screen. */
  const [focus, setFocus] = useState('');
  /** The new place of what was dragged, for who cannot see it. */
  const [moved, setMoved] = useState('');
  const undoButton = useRef<HTMLButtonElement>(null);

  // After the sheet that goes has given the focus away.
  useEffect(() => {
    if (removed) undoButton.current?.focus();
  }, [removed]);
  useEffect(() => {
    if (!focus) return;
    document.getElementById(focus)?.focus();
    setFocus('');
  }, [focus]);

  const { items } = draft;
  const exerciseOf = (item: SessionItem) => exercises.find((e) => e.id === item.exerciseId);
  const openIndex = items.findIndex((item) => item.id === openId);
  const open = items[openIndex];
  const openExercise = open && exerciseOf(open);
  const full = items.length >= MAX_ITEMS;
  // Archived since it was removed, such as on another device: putting it back could not be saved.
  const gone = removed && exercises.find((e) => e.id === removed.item.exerciseId)?.archived !== false;
  const notice = sharedNotice(week, draft.id, day);

  const setItems = (next: SessionItem[]) => change({ ...draft, items: next });
  const setItem = (next: SessionItem) => setItems(items.map((item) => (item.id === next.id ? next : item)));

  const { rowProps } = useReorder({
    count: items.length,
    onMove: (from, to) => {
      setItems(reordered(items, from, to));
      const name = exerciseOf(items[from]!)?.name ?? 'Ejercicio';
      setMoved(`${name}, posición ${to + 1} de ${items.length}`);
    },
  });

  function move(index: number, direction: 1 | -1) {
    const next = [...items];
    [next[index], next[index + direction]] = [next[index + direction]!, next[index]!];
    setItems(next);
  }

  function remove(index: number) {
    const item = items[index]!;
    setOpenId('');
    setRemoved({ item, index, name: exerciseOf(item)?.name ?? 'un ejercicio' });
    setItems(items.filter((other) => other !== item));
  }

  // Back where it was, unless the exercise is in the session again by now.
  function undo() {
    const { item, index } = removed!;
    setRemoved(null);
    if (items.some((other) => other.exerciseId === item.exerciseId)) return;
    setItems(items.toSpliced(index, 0, item));
    setFocus(`item-${item.id}`);
  }

  return (
    <Screen title={draft.name}>
      <div className="day-line">
        <Link className="link back" to="/rutina">
          <span aria-hidden="true">‹&nbsp;</span>Semana
        </Link>
        <button className="link" type="button" onClick={() => setSheet('rename')}>
          Cambiar nombre
        </button>
      </div>
      <div className="stack">
        {day && (
          <div className="day-line">
            <span>{WEEKDAYS[day - 1]!.name}</span>
            <button className="link" type="button" onClick={() => setChangingDay(day)}>
              Cambiar este día
            </button>
          </div>
        )}
        {notice && <p className="callout">{notice}</p>}
      </div>
      <SaveState {...state} />
      <div className="stack">
        <div className="card list items">
          {items.length ? (
            <ul className="rows">
              {items.map((item, index) => {
                const exercise = exerciseOf(item);
                if (!exercise) return null;
                const series = `series de ${exercise.name}`;
                return (
                  <li key={item.id} {...rowProps(index)}>
                    <button id={`item-${item.id}`} className="pick what" type="button" onClick={() => setOpenId(item.id)}>
                      <span className="name">{exercise.name}</span>
                      <small>
                        {describeItem(item, exercise)}
                        {restNote(item.restSeconds)}
                      </small>
                      {exercise.archived && <small className="warning">Archivado: quítalo para guardar.</small>}
                    </button>
                    <Stepper
                      label={`Series de ${exercise.name}`}
                      noun={series}
                      text={item.sets}
                      atMin={item.sets <= 1}
                      atMax={item.sets >= MAX_SETS}
                      onLess={() => setItem({ ...items[index]!, sets: item.sets - 1 })}
                      onMore={() => setItem({ ...items[index]!, sets: item.sets + 1 })}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="empty none">Todavía no tiene ejercicios.</p>
          )}
        </div>
        {items.length > 1 && <p className="muted">Deja presionado un ejercicio para moverlo.</p>}
        {/* Always there, so that what it comes to say is announced. */}
        <p className="announce" role="status">
          {moved}
        </p>
        {removed && (
          <div className="undo">
            {gone ? (
              <p className="name" role="status">
                {removed.name} se archivó. Recupéralo en Ejercicios para volver a añadirlo.
              </p>
            ) : (
              <>
                <p className="name">Quitaste {removed.name}.</p>
                <button ref={undoButton} className="link" type="button" disabled={full} onClick={undo}>
                  Deshacer
                </button>
              </>
            )}
          </div>
        )}
        {full ? (
          <p className="muted">{FULL_SESSION}</p>
        ) : (
          <button className="button large" type="button" onClick={() => setSheet('pick')}>
            Agregar ejercicio
          </button>
        )}
        <Check
          label="Opcional"
          hint="No cuenta para la constancia"
          checked={draft.optional}
          onChange={(optional) => change({ ...draft, optional })}
        />
        <button
          className="button secondary large"
          type="button"
          // A save on its way could arrive after the archiving.
          disabled={state.status === 'saving'}
          onClick={() => setSheet('archive')}
        >
          Archivar sesión
        </button>
      </div>

      {open && openExercise && (
        <ItemSheet
          item={open}
          exercise={openExercise}
          position={openIndex + 1}
          count={items.length}
          onChange={setItem}
          onMove={(direction) => move(openIndex, direction)}
          onRemove={() => remove(openIndex)}
          onClose={() => setOpenId('')}
        >
          <SaveState {...state} />
        </ItemSheet>
      )}
      {sheet === 'pick' && (
        <PickExerciseSheet
          taken={items.map((item) => item.exerciseId)}
          onPick={(exercise) => {
            setSheet(null);
            if (removed?.item.exerciseId === exercise.id) setRemoved(null);
            setItems([...items, newItem(exercise)]);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {changingDay && (
        <DaySheet
          weekday={changingDay}
          onClose={() => setChangingDay(undefined)}
          onSet={(sessionId) => {
            setChangingDay(undefined);
            void navigate(sessionId ? `/rutina/${sessionId}?dia=${changingDay}` : '/rutina', { replace: true });
          }}
        />
      )}
      {sheet === 'rename' && (
        <RenameSheet
          session={draft}
          onRename={(name) => change({ ...draft, name })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'archive' && (
        <ArchiveSessionSheet
          session={draft}
          onArchived={() => void navigate('/rutina', { replace: true })}
          onClose={() => setSheet(null)}
        />
      )}
    </Screen>
  );
}
