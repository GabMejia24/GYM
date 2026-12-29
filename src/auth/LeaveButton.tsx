import { useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { useLeave } from '@/auth/useLeave';
import { createOutbox, isUnsent } from '@/offline/outbox';
import { Sheet } from '@/ui/Sheet';

type Props = {
  className: string;
  label?: string;
  disabled?: boolean;
  /** Names of what signing out would lose. */
  lost?: string[];
};

/** How many documents of the account are on this phone only, and how many of those it could not save. */
function unsent(userId: string | undefined) {
  if (!userId) return { waiting: 0, unsaved: 0 };
  const outbox = createOutbox(userId, () => {});
  const left = outbox.list().filter(isUnsent);
  return { waiting: left.length, unsaved: left.filter(outbox.onlyInMemory).length };
}

/** Every way of signing out: it asks first when something is not saved on the server. */
export function LeaveButton({ className, label = 'Salir de la sesión', disabled, lost = [] }: Props) {
  const leave = useLeave();
  const { userId } = useAuth();
  const [asking, setAsking] = useState(false);
  // Read while the sheet is open, as things may finish saving meanwhile.
  const { waiting, unsaved } = asking ? unsent(userId) : { waiting: 0, unsaved: 0 };

  return (
    <>
      <button
        className={className}
        type="button"
        disabled={disabled}
        onClick={() => (lost.length || unsent(userId).waiting ? setAsking(true) : void leave())}
      >
        {label}
      </button>
      {asking && (
        <Sheet title="Salir de la sesión" onClose={() => setAsking(false)}>
          <div className="stack">
            {lost.length > 0 && (
              <p className="name">Se perderán los cambios sin guardar de {new Intl.ListFormat('es').format(lost)}.</p>
            )}
            {waiting > 0 && (
              <p>
                {waiting === 1 ? 'Queda 1 registro' : `Quedan ${waiting} registros`} sin enviar.{' '}
                {!unsaved
                  ? 'Se guardan en este teléfono y se envían cuando vuelvas a entrar con esta cuenta.'
                  : `El teléfono no pudo guardar ${unsaved}: ${
                      unsaved === 1
                        ? 'se pierde si cierras la app antes de enviarlo.'
                        : 'se pierden si cierras la app antes de enviarlos.'
                    }`}
              </p>
            )}
            {!lost.length && !waiting && <p>Ya está todo guardado.</p>}
            <button className="button large" type="button" onClick={() => void leave()}>
              {lost.length ? 'Salir sin guardar' : 'Salir'}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
