import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useGym } from '@/gym/GymProvider';
import { weekdayOf } from '@/gym/plan';
import { useToday } from '@/gym/useToday';
import { dateProblem, dayBefore, earliestDay } from '@/training/days';
import { DateField } from '@/training/sheets/DateField';
import { useTraining } from '@/training/TrainingProvider';
import { useFinished } from '@/training/useFinished';
import { Sheet } from '@/ui/Sheet';

/** Starts the workout of a day gone by, which is then noted as any other. */
export function PastWorkoutSheet({ onClose }: { onClose: () => void }) {
  const { week, sessions } = useGym();
  const { start } = useTraining();
  const finished = useFinished();
  const navigate = useNavigate();
  const today = useToday();
  const [date, setDate] = useState(() => dayBefore(new Date()));
  const [problem, setProblem] = useState('');
  const field = useRef<HTMLInputElement>(null);

  // Empty while the date is being typed.
  const planned = date ? week[weekdayOf(new Date(`${date}T12:00`))] : undefined;
  const choices = sessions
    .filter((session) => session.items.length)
    .sort((a, b) => Number(b.id === planned) - Number(a.id === planned));

  function pick(sessionId: string) {
    const now = new Date();
    const wrong = date > dayBefore(now) ? 'Elige un día anterior a hoy.' : dateProblem(date, now);
    setProblem(wrong);
    if (wrong) return field.current!.focus();
    if (start(sessionId, date)) void navigate('/entrenar');
  }

  return (
    <Sheet title="Anotar un día anterior" onClose={onClose}>
      <div className="stack">
        <DateField
          value={date}
          min={earliestDay(today)}
          max={dayBefore(today)}
          onChange={(value) => {
            setDate(value);
            setProblem('');
          }}
          problem={problem}
          ref={field}
        />
        <p className="muted">¿Qué sesión hiciste?</p>
        <ul className="rows" aria-label="Sesiones">
          {choices.map((session) => {
            const noted = finished.some((w) => w.date === date && w.sessionId === session.id);
            const notes = [session.id === planned && 'Tocaba ese día', noted && 'Ya anotada ese día'].filter(Boolean);
            return (
              <li key={session.id}>
                <button className="pick" type="button" onClick={() => pick(session.id)}>
                  <span className="name">{session.name}</span>
                  <small className="muted">
                    {notes.join(' · ') ||
                      `${session.items.length} ${session.items.length === 1 ? 'ejercicio' : 'ejercicios'}`}
                  </small>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </Sheet>
  );
}
