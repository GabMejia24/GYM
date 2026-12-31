import { type FormEvent, useRef, useState } from 'react';
import { useGym } from '@/gym/GymProvider';
import { formatWeight } from '@/gym/labels';
import { useToday } from '@/gym/useToday';
import { inUnit, readBodyWeight } from '@/training/bodyWeight';
import { dateProblem, earliestDay } from '@/training/days';
import { DateField } from '@/training/sheets/DateField';
import { NumberField } from '@/training/sheets/NumberField';
import { useTraining } from '@/training/TrainingProvider';
import { localDate } from '@/training/workout';
import { Sheet } from '@/ui/Sheet';

export function BodyWeightSheet({ onClose }: { onClose: () => void }) {
  const { unit } = useGym().settings;
  const { bodyWeight, saveBodyWeight } = useTraining();
  const today = useToday();
  const [date, setDate] = useState(() => localDate(new Date()));
  /** Null until something is typed: what that day already has is shown. */
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ field: 'weight' | 'date'; text: string }>();
  const weightField = useRef<HTMLInputElement>(null);
  const dateField = useRef<HTMLInputElement>(null);
  const day = bodyWeight.find((d) => d.date === date);
  const existing = day ? inUnit(day, unit) : null;
  const value = typed ?? String(existing ?? '');

  function submit(event: FormEvent) {
    event.preventDefault();
    const wrong = dateProblem(date, new Date());
    if (wrong) {
      setProblem({ field: 'date', text: wrong });
      return dateField.current!.focus();
    }
    const read = readBodyWeight(value);
    if ('problem' in read) {
      setProblem({ field: 'weight', text: read.problem });
      return weightField.current!.focus();
    }
    if (read.weight !== existing) saveBodyWeight(date, read.weight, unit);
    onClose();
  }

  return (
    <Sheet title="Anotar peso corporal" onClose={onClose} keep={typed !== null} first={weightField}>
      <form className="stack" onSubmit={submit} noValidate>
        <DateField
          value={date}
          min={earliestDay(today)}
          max={localDate(today)}
          onChange={(next) => {
            setProblem(undefined);
            setDate(next);
          }}
          problem={problem?.field === 'date' ? problem.text : ''}
          ref={dateField}
        />
        <NumberField
          label={`Peso (${unit})`}
          decimal
          value={value}
          onChange={(next) => {
            setProblem(undefined);
            setTyped(next);
          }}
          problem={problem?.field === 'weight' ? problem.text : ''}
          ref={weightField}
        />
        <button className="button large" type="submit">
          Guardar peso
        </button>
        {existing !== null && (
          <>
            <p className="muted">Ese día tiene {formatWeight(existing, unit)}. El número nuevo lo reemplaza.</p>
            <button
              className="link"
              type="button"
              onClick={() => {
                saveBodyWeight(date, null, unit);
                onClose();
              }}
            >
              Borrar el peso de ese día
            </button>
          </>
        )}
      </form>
    </Sheet>
  );
}
