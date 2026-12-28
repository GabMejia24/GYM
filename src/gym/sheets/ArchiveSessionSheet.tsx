import { ErrorText } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import { dayList, daysOf } from '@/gym/plan';
import type { Session } from '@/gym/types';
import { useSave } from '@/gym/useSave';
import { Sheet } from '@/ui/Sheet';

type Props = { session: Session; onArchived: () => void; onClose: () => void };

export function ArchiveSessionSheet({ session, onArchived, onClose }: Props) {
  const { week, drafts } = useGym();
  const days = daysOf(week, session.id);
  const { busy, error, save } = useSave();

  return (
    <Sheet title="Archivar sesión" busy={busy} onClose={onClose}>
      <div className="stack">
        <p className="name">
          {session.name} dejará de salir en tu rutina
          {days.length > 0 && `, y ${dayList(days)} ${days.length > 1 ? 'quedan' : 'queda'} de descanso`}.
        </p>
        <p className="muted">Por ahora no se puede recuperar desde la app.</p>
        <ErrorText>{error}</ErrorText>
        <button
          className="button large"
          type="button"
          disabled={busy}
          onClick={() =>
            void save(async (api) => {
              await api.archiveSession(session.id);
              drafts.forget(session.id);
            }, onArchived)
          }
        >
          {busy ? 'Archivando' : 'Archivar'}
        </button>
      </div>
    </Sheet>
  );
}
