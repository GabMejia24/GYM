import { useToday } from '@/gym/useToday';
import { clockText } from '@/training/clockText';
import { dayName } from '@/training/days';
import type { Workout } from '@/training/types';
import { useNow } from '@/training/useNow';
import { useRestOver } from '@/training/useRest';
import { isPast } from '@/training/workout';

// The two things that move each second, each on its own so that nothing else is painted again.

/** How long the workout has been going. */
function Clock({ since }: { since: string }) {
  const now = useNow(1000);
  return (
    <span className="clock muted" role="timer" aria-label="Tiempo de entreno">
      {clockText(Math.max(0, Math.floor((now - Date.parse(since)) / 1000)))}
    </span>
  );
}

/** How long it has been going or, of one noted after its day, which day that was. */
export function WorkoutTime({ workout }: { workout: Workout }) {
  const today = useToday();
  if (!isPast(workout)) return <Clock since={workout.startedAt} />;
  return <span className="muted">{dayName(workout.date, today)}</span>;
}

/** The countdown, and for a moment that it ended. RestWarning says that to a screen reader. */
export function RestBar({ onSkip }: { onSkip: () => void }) {
  const { rest, over } = useRestOver();

  if (over) {
    return (
      <div className="rest" aria-hidden="true">
        <b>Descanso terminado</b>
      </div>
    );
  }
  if (!rest.left) return null;
  return (
    <div className="rest">
      <span className="muted" aria-hidden="true">
        Descanso
      </span>
      <b role="timer" aria-label="Descanso">
        {clockText(rest.left)}
      </b>
      <button type="button" onClick={() => rest.add(15)}>
        +15 s
      </button>
      <button
        type="button"
        onClick={() => {
          rest.skip();
          onSkip();
        }}
      >
        Saltar
      </button>
      <span className="bar" style={{ transform: `scaleX(${Math.min(1, rest.left / rest.total)})` }} />
    </div>
  );
}
