import { type FormEvent, useRef, useState } from 'react';
import { ErrorText, TextField } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import { bySpanishName } from '@/gym/labels';
import { isConflict, isTakenName, mayHaveArrived } from '@/gym/messages';
import { type Weekday, WEEKDAYS } from '@/gym/plan';
import { useSave } from '@/gym/useSave';
import { Sheet } from '@/ui/Sheet';

type Props = {
  weekday: Weekday;
  /** Called once the day is saved, with its session or null for rest. */
  onSet: (sessionId: string | null, created: boolean) => void;
  onClose: () => void;
};

/** What a day does: one of the sessions, a new one, or rest. */
export function DaySheet({ weekday, onSet, onClose }: Props) {
  const { sessions, week } = useGym();
  const current = week[weekday] ?? null;
  // Once per opened sheet, so that creating again never makes a second one.
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const { busy, error, setError, save } = useSave();
  /** The new session once it exists, such as after the day could not be set. */
  const created = sessions.find((session) => session.id === id);
  /** Its creation was sent and no answer says how it ended. */
  const [doubt, setDoubt] = useState(false);
  // Once a read shows the day set, a retry has nothing left to write, whatever it shows later.
  const assigned = useRef(false);
  if (week[weekday] === id) assigned.current = true;
  // The one being created is not a choice yet, even if it was saved and the day was not.
  const choices = sessions.filter((session) => session.id !== id || error).sort(bySpanishName);

  function choose(sessionId: string | null) {
    if (sessionId === current) onClose();
    else void save((api) => api.setDay(weekday, sessionId), () => onSet(sessionId, false));
  }

  function create(event: FormEvent) {
    event.preventDefault();
    const missing = !created && !name.trim();
    setProblem(missing ? 'Escribe un nombre.' : '');
    if (missing) {
      setError('');
      field.current!.focus();
      return;
    }
    if (assigned.current) {
      onSet(id, true);
      return;
    }
    void save(
      async (api) => {
        // A retry only does what is missing: the new, empty session must not go over what it
        // holds by now.
        if (!created) {
          try {
            await api.saveSession({ id, revision: 0, name, optional: false, items: [] });
          } catch (error) {
            // It exists with other contents: creating is not what is missing.
            if (!isConflict(error)) {
              // A taken name says it was never created, so the name can change.
              if (mayHaveArrived(error)) setDoubt(true);
              else if (isTakenName(error)) setDoubt(false);
              throw error;
            }
          }
        }
        await api.setDay(weekday, id);
      },
      () => onSet(id, true),
    );
  }

  return (
    <Sheet title={WEEKDAYS[weekday - 1]!.name} busy={busy} onClose={onClose}>
      <div className="stack">
        <div className="choices">
          {choices.map((session) => (
            <button
              key={session.id}
              type="button"
              aria-pressed={session.id === current}
              disabled={busy}
              onClick={() => choose(session.id)}
            >
              <span className="name">{session.name}</span>
            </button>
          ))}
          <button type="button" aria-pressed={current === null} disabled={busy} onClick={() => choose(null)}>
            Descanso
          </button>
        </div>
        <form className="stack" onSubmit={create}>
          <TextField
            label="Nueva sesión"
            value={created?.name ?? name}
            onChange={setName}
            disabled={busy || doubt || !!created}
            maxLength={40}
            placeholder="Por ejemplo, Empuje"
            problem={problem}
            ref={field}
          />
          <ErrorText>{error}</ErrorText>
          <button className={`button large${choices.length ? ' secondary' : ''}`} type="submit" disabled={busy}>
            Crear sesión
          </button>
        </form>
      </div>
    </Sheet>
  );
}
