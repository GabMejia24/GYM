import { type FormEvent, useRef, useState } from 'react';
import { useToday } from '@/gym/useToday';
import { dateProblem, earliestDay } from '@/training/days';
import { DateField } from '@/training/sheets/DateField';
import { NumberField } from '@/training/sheets/NumberField';
import { formatSteps, readSteps } from '@/training/steps';
import { useTraining } from '@/training/TrainingProvider';
import { localDate } from '@/training/workout';
import { Sheet } from '@/ui/Sheet';

export function StepsSheet({ onClose }: { onClose: () => void }) {
  const { stepsOf, saveSteps } = useTraining();
  const today = useToday();
  const [date, setDate] = useState(() => localDate(new Date()));
  /** Null until something is typed: what that day already has is shown. */
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ field: 'steps' | 'date'; text: string }>();
  const stepsField = useRef<HTMLInputElement>(null);
  const dateField = useRef<HTMLInputElement>(null);
  const value = typed ?? String(stepsOf(date) ?? '');

  function submit(event: FormEvent) {
    event.preventDefault();
    const wrong = dateProblem(date, new Date());
    if (wrong) {
      setProblem({ field: 'date', text: wrong });
      dateField.current!.focus();
      return;
    }
    const read = readSteps(value);
    if ('problem' in read) {
      setProblem({ field: 'steps', text: read.problem });
      stepsField.current!.focus();
      return;
    }
    if (read.steps !== stepsOf(date)) saveSteps(date, read.steps);
    onClose();
  }

  return (
    <Sheet title="Anotar pasos" onClose={onClose} keep={typed !== null} first={stepsField}>
      <form className="stack" onSubmit={submit} noValidate>
        {/* The day first: it is what the number is noted for. */}
        <DateField
          value={date}
          min={earliestDay(today)}
          max={localDate(today)}
          onChange={setDate}
          problem={problem?.field === 'date' ? problem.text : ''}
          ref={dateField}
        />
        <NumberField
          label="Pasos"
          value={value}
          onChange={setTyped}
          problem={problem?.field === 'steps' ? problem.text : ''}
          ref={stepsField}
        />
        <button className="button large" type="submit">
          Guardar pasos
        </button>
        <p className="muted">
          {stepsOf(date) === null
            ? 'Míralos en tu reloj y anótalos aquí.'
            : `Ese día tiene ${formatSteps(stepsOf(date)!)}. El número nuevo lo reemplaza.`}
        </p>
      </form>
    </Sheet>
  );
}
