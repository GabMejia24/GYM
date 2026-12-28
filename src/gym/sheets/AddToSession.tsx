import { useGym } from '@/gym/GymProvider';
import { bySpanishName } from '@/gym/labels';
import { MAX_ITEMS, newItem } from '@/gym/plan';
import type { Exercise, Session } from '@/gym/types';

/** The sessions an exercise can go to. Part of the sheet of the exercise. */
export function AddToSession({ exercise, onAdded }: { exercise: Exercise; onAdded: (sessionId: string) => void }) {
  const { sessions, drafts } = useGym();
  if (!sessions.length) return <p className="muted">Todavía no tienes sesiones. Crea una desde la semana.</p>;

  const why = ({ items }: Session) =>
    items.some((item) => item.exerciseId === exercise.id) ? 'Ya está' : items.length >= MAX_ITEMS ? 'Llena' : '';

  // Through the drafts, so that it joins whatever of that session is still being saved.
  function add(session: Session) {
    drafts.change({ ...session, items: [...session.items, newItem(exercise)] });
    onAdded(session.id);
  }

  return (
    <div className="choices">
      {[...sessions].sort(bySpanishName).map((session) => (
        <button key={session.id} type="button" disabled={why(session) !== ''} onClick={() => add(session)}>
          <span className="name">{session.name}</span>
          {why(session) && <small>{why(session)}</small>}
        </button>
      ))}
    </div>
  );
}
