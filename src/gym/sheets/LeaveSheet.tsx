import { useGym } from '@/gym/GymProvider';
import { Sheet } from '@/ui/Sheet';

/** Asked before signing out with changes that only this screen's memory has. */
export function LeaveSheet({ onLeave, onClose }: { onLeave: () => void; onClose: () => void }) {
  // They may finish saving while this is open.
  const { drafts, settingsDraft } = useGym();
  const names = drafts.unsaved().map((entry) => entry.draft.name);
  if (settingsDraft.pending()) names.push('tus ajustes');

  return (
    <Sheet title="Salir de la sesión" onClose={onClose}>
      <div className="stack">
        <p className="name">
          {names.length
            ? `Se perderán los cambios sin guardar de ${new Intl.ListFormat('es').format(names)}.`
            : 'Ya está todo guardado.'}
        </p>
        <button className="button large" type="button" onClick={onLeave}>
          {names.length ? 'Salir sin guardar' : 'Salir'}
        </button>
      </div>
    </Sheet>
  );
}
