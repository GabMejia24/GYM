import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { dayName } from '@/training/days';
import { takeOverText } from '@/training/takeOverText';
import { useTraining } from '@/training/TrainingProvider';
import type { Workout } from '@/training/types';
import { finish, isPast, lastNoted } from '@/training/workout';
import { ConfirmSheet } from '@/ui/ConfirmSheet';

/** After this long with nothing noted, a workout was probably left open. */
const FORGOTTEN_MS = 12 * 60 * 60 * 1000;

/** One of another day with nothing noted has no time to go by: it was only just started, or is seen as open. */
export function isForgotten(workout: Workout, now: number) {
  const last = lastNoted(workout)?.at ?? (isPast(workout) ? null : workout.startedAt);
  return last !== null && now - Date.parse(last) > FORGOTTEN_MS;
}

const moment = (iso: string) =>
  new Date(iso).toLocaleString('es', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });

export function Elsewhere({ workout }: { workout: Workout }) {
  const { open, takeOver } = useTraining();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);

  return (
    <div className="card">
      <h2>Entreno en otro dispositivo</h2>
      <p className="name">
        {workout.sessionName},{' '}
        {isPast(workout) ? `del ${dayName(workout.date, new Date()).toLowerCase()}` : `empezado el ${moment(workout.startedAt)}`}.
      </p>
      {open ? (
        <p className="muted">Para continuarlo aquí, termina primero el de este teléfono.</p>
      ) : (
        <button className="button secondary large" type="button" onClick={() => setAsking(true)}>
          Continuar aquí
        </button>
      )}
      {asking && (
        <ConfirmSheet
          {...takeOverText(workout.sessionName)}
          onClose={() => setAsking(false)}
          onConfirm={() => {
            if (takeOver()) void navigate('/entrenar', { state: { resume: true } });
          }}
        />
      )}
    </div>
  );
}

/** Asked, never done by itself. */
export function Forgotten({ workout }: { workout: Workout }) {
  const { update } = useTraining();
  const [asking, setAsking] = useState(false);
  const last = lastNoted(workout);
  // A set can arrive while the question is on screen, which then no longer applies.
  if (asking && last) setAsking(false);

  // Both go by the stored copy, which may hold more than what is on screen.
  function end() {
    update(workout.id, (w) => {
      const noted = lastNoted(w);
      return noted && Date.now() - Date.parse(noted.at) > FORGOTTEN_MS ? finish(w, new Date(noted.at)) : w;
    });
  }
  const drop = () => update(workout.id, (w) => (lastNoted(w) ? w : { ...w, discarded: true }));
  const since = !last
    ? `Empezado: ${moment(workout.startedAt)}. No tiene series.`
    : `${last.bySet ? 'Última serie' : 'Último ejercicio marcado'}: ${moment(last.at)}.`;

  return (
    <div className="card">
      <div className="title-line">
        <h2 className="name">{workout.sessionName}</h2>
        <span className="muted">Sin terminar</span>
      </div>
      <p>{since}</p>
      {last ? (
        <>
          <button className="button large" type="button" onClick={end}>
            Terminar
          </button>
          <Link className="button secondary large" to="/entrenar" state={{ resume: true }}>
            Seguir
          </Link>
        </>
      ) : (
        <>
          <Link className="button large" to="/entrenar" state={{ resume: true }}>
            Seguir
          </Link>
          <button className="button secondary large" type="button" onClick={() => setAsking(true)}>
            Descartar
          </button>
        </>
      )}
      {asking && (
        <ConfirmSheet
          title="Descartar entreno"
          text="No tiene ninguna serie. Se descarta y no cuenta."
          action="Descartar"
          onClose={() => setAsking(false)}
          onConfirm={drop}
        />
      )}
    </div>
  );
}
