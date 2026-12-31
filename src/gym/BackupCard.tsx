import { useState } from 'react';
import { useAccount, useGym } from '@/gym/GymProvider';
import { useTraining } from '@/training/TrainingProvider';
import { localDate } from '@/training/workout';

/** Some browsers read the address of a download late. */
const RELEASE_MS = 60_000;

function download(text: string, name: string) {
  const address = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(address), RELEASE_MS);
}

/** A file with everything the server has of the account. */
export function BackupCard() {
  const { api, ready } = useAccount();
  const { lastExport, reload } = useGym();
  const { sendAll } = useTraining();
  const [state, setState] = useState<'idle' | 'working' | 'failed' | 'sent'>('idle');
  const [left, setLeft] = useState(0);

  async function save() {
    setState('working');
    try {
      // First what is only on the phone, so that the copy has it.
      const unsent = await sendAll();
      if (!(await ready())) throw new Error('signed out');
      const copy = await api.exportAll();
      download(JSON.stringify(copy), `mi-entreno-${localDate(new Date())}.json`);
      setLeft(unsent);
      setState('sent');
    } catch {
      return setState('failed');
    }
    // The file is already on its way: only its date is missing.
    await api.noteExport().then(reload, () => {});
  }

  return (
    <div className="card stack">
      <h2 className="discs-title">Copia de seguridad</h2>
      <p className="muted">
        Un archivo con tu rutina, entrenos, cardio, pasos y peso corporal. Contiene datos personales: guárdalo en un
        lugar privado.
      </p>
      <p>
        {lastExport
          ? `Última copia: ${new Date(lastExport).toLocaleDateString('es', { dateStyle: 'long' })}.`
          : 'Todavía no has hecho ninguna.'}
      </p>
      <button className="button secondary" type="button" disabled={state === 'working'} onClick={() => void save()}>
        {state === 'working' ? 'Preparando…' : 'Descargar copia'}
      </button>
      <div role="status">
        {state === 'sent' && <p>Copia enviada a descargar. Comprueba que está en tus descargas.</p>}
        {state === 'sent' && left > 0 && (
          <p>No incluye lo que este teléfono todavía no ha podido enviar. Haz otra cuando se envíe.</p>
        )}
      </div>
      {state === 'failed' && (
        <p className="message" role="alert">
          No se pudo hacer la copia. Comprueba la conexión e inténtalo de nuevo.
        </p>
      )}
    </div>
  );
}
