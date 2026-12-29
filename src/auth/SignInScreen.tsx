import { type FormEvent, useState } from 'react';
import { type Outcome, useAuth } from '@/auth/AuthProvider';
import { BAD_LINK } from '@/auth/messages';
import { EntryLayout } from '@/auth/EntryLayout';
import { APP_NAME } from '@/lib/edition';
import { holdsUnsent } from '@/offline/outbox';

export function SignInScreen({ allowSignup }: { allowSignup: boolean }) {
  const { signIn, signUp, requestReset, linkError } = useAuth();
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<Outcome>) {
    setOutcome(null);
    setBusy(true);
    setOutcome(await action());
    setBusy(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setOutcome({ ok: false, message: 'Escribe tu correo y tu contraseña.' });
    } else if (creating && password.length < 10) {
      setOutcome({ ok: false, message: 'Usa al menos 10 caracteres.' });
    } else {
      void run(() => (creating ? signUp : signIn)(email.trim(), password));
    }
  }

  function reset() {
    if (!email.trim()) setOutcome({ ok: false, message: 'Escribe tu correo para enviarte el enlace.' });
    else void run(() => requestReset(email.trim()));
  }

  function toggle() {
    setCreating(!creating);
    setOutcome(null);
  }

  return (
    <EntryLayout documentTitle={creating ? 'Crear cuenta' : 'Entrar'} title={APP_NAME}>
      <p className="intro">
        Tu semana de entreno, <br />
        en un solo lugar.
      </p>
      {/* Leaving the account removes nothing: only that it is there is said, never what it is. */}
      {holdsUnsent() && <p className="muted">Lo que anotaste sigue en este teléfono.</p>}
      {linkError && !outcome && (
        <p className="message" role="alert">
          {BAD_LINK} Pide uno nuevo con «Olvidé mi contraseña».
        </p>
      )}
      <form className="form" onSubmit={submit} noValidate>
        <div className="fields">
          <label>
            Correo
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Contraseña
          <input
            type="password"
            autoComplete={creating ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        </div>
        {outcome && !outcome.ok && (
          <p className="message" role="alert">
            {outcome.message}
          </p>
        )}
        {outcome?.ok && outcome.notice && (
          <p className="message" role="status">
            {outcome.notice}
          </p>
        )}
        <button className="button large" type="submit" disabled={busy}>
          {creating ? 'Crear cuenta' : 'Entrar'}
        </button>
      </form>
      {!creating && (
        <button className="link" type="button" onClick={reset} disabled={busy}>
          Olvidé mi contraseña
        </button>
      )}
      {allowSignup && (
        <button className="link" type="button" onClick={toggle} disabled={busy}>
          {creating ? 'Ya tengo cuenta' : 'Crear cuenta'}
        </button>
      )}
    </EntryLayout>
  );
}
