import { useId, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useUnsaved } from '@/lib/unsaved';

/**
 * Registers the service worker. Mount it once and outside StrictMode,
 * which would run the registration twice.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  const [postponed, setPostponed] = useState(false);
  // Updating reloads the page, which would lose them.
  const unsaved = useUnsaved();
  // Explained only when the user has something to do; a normal save must not move the page.
  const failed = unsaved === 'failed';
  const why = useId();

  if (!needRefresh || postponed) return null;

  return (
    <div className="update" role="status">
      <span>Hay una versión nueva</span>
      <button
        className="button secondary"
        type="button"
        disabled={unsaved !== 'none'}
        aria-describedby={failed ? why : undefined}
        onClick={() => void updateServiceWorker(true)}
      >
        Actualizar
      </button>
      <button className="link" type="button" onClick={() => setPostponed(true)}>
        Ahora no
      </button>
      {failed && <p id={why}>Guarda o reintenta tus cambios antes de actualizar.</p>}
    </div>
  );
}
