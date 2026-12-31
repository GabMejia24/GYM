import { formatNumber } from '@/gym/labels';
import { useToday } from '@/gym/useToday';
import { DUE_CLEARLY } from '@/training/deload';
import { useTraining } from '@/training/TrainingProvider';
import { localDate } from '@/training/workout';

/** Proposes a deload week when it is due, or says that this is one. Only the user starts it. */
export function DeloadCard() {
  const { deloadOn, deloadDue, setDeload, snoozeDeload } = useTraining();
  const date = localDate(useToday());
  // The buttons go with what they change, so the focus goes to the heading of the screen.
  const then = (change: () => void) => () => {
    change();
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  };

  if (deloadOn(date)) {
    return (
      <section className="card stack" aria-label="Semana de descarga">
        <h2>Semana de descarga</h2>
        <p className="muted">
          La mitad de las series, con el mismo peso. Vale para los entrenos que empieces esta semana.
        </p>
        <button className="link" type="button" onClick={then(() => setDeload(date, false))}>
          Quitar descarga
        </button>
      </section>
    );
  }
  const weeks = deloadDue(date);
  if (!weeks) return null;
  const clearly = weeks >= DUE_CLEARLY;
  return (
    <section className={clearly ? 'card notice stack' : 'card stack'} aria-label="Semana de descarga">
      {clearly && <h2>Te toca una semana de descarga</h2>}
      <p className={clearly ? undefined : 'muted'}>
        Llevas {formatNumber(weeks)} semanas seguidas entrenando. En una semana de descarga haces la mitad de las
        series, con el mismo peso.
      </p>
      <div className="buttons">
        <button
          className={clearly ? 'button secondary' : 'link'}
          type="button"
          onClick={then(() => setDeload(date, true))}
        >
          Empezar descarga
        </button>
        <button className="link" type="button" onClick={then(() => snoozeDeload(date))}>
          Posponer una semana
        </button>
      </div>
    </section>
  );
}
