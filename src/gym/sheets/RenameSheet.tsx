import { type FormEvent, useRef, useState } from 'react';
import { TextField } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import type { Session } from '@/gym/types';
import { Sheet } from '@/ui/Sheet';

type Props = { session: Session; onRename: (name: string) => void; onClose: () => void };

/**
 * The new name joins the other edits of the session. A name that is taken is refused here: once
 * in the draft, the database would refuse every save that carries it.
 */
export function RenameSheet({ session, onRename, onClose }: Props) {
  const { sessions } = useGym();
  const [name, setName] = useState(session.name);
  const [problem, setProblem] = useState('');
  const field = useRef<HTMLInputElement>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    const taken = sessions.some((s) => s.id !== session.id && s.name.toLowerCase() === next.toLowerCase());
    if (!next || taken) {
      setProblem(next ? 'Ya tienes una sesión con ese nombre.' : 'Escribe un nombre.');
      field.current!.focus();
      return;
    }
    if (next !== session.name) onRename(next);
    onClose();
  }

  return (
    <Sheet title="Cambiar nombre" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <TextField label="Nombre" value={name} onChange={setName} maxLength={40} problem={problem} ref={field} />
        <button className="button large" type="submit">
          Guardar nombre
        </button>
      </form>
    </Sheet>
  );
}
