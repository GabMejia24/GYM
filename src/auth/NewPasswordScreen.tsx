import { type FormEvent, useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { EntryLayout } from '@/auth/EntryLayout';

export function NewPasswordScreen() {
  const { setNewPassword, signOut, userId: recoveredId } = useAuth();
  // The form belongs to the account it was opened for.
  const [userId] = useState(recoveredId!);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 10) {
      setError('Usa al menos 10 caracteres.');
      return;
    }
    setError('');
    setBusy(true);
    const outcome = await setNewPassword(password, userId);
    setBusy(false);
    if (!outcome.ok) setError(outcome.message);
  }

  return (
    <EntryLayout documentTitle="Contraseña nueva" title="Elige una contraseña nueva">
      <form className="form" onSubmit={submit} noValidate>
        <div className="fields">
        <label>
          Contraseña nueva
          <input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        </div>
        {error && (
          <p className="message" role="alert">
            {error}
          </p>
        )}
        <button className="button large" type="submit" disabled={busy}>
          {busy ? 'Guardando' : 'Guardar contraseña'}
        </button>
      </form>
      <button className="link" type="button" onClick={signOut} disabled={busy}>
        Cancelar
      </button>
    </EntryLayout>
  );
}
