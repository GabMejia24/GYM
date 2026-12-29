import { useState } from 'react';
import { useToday } from '@/gym/useToday';
import { StepsSheet } from '@/training/sheets/StepsSheet';
import { formatSteps } from '@/training/steps';
import { useTraining } from '@/training/TrainingProvider';
import { localDate } from '@/training/workout';

/** The steps of today, on Hoy and on Cardio. */
export function StepsCard() {
  const { stepsOf } = useTraining();
  const steps = stepsOf(localDate(useToday()));
  const [noting, setNoting] = useState(false);

  return (
    <section className="card steps">
      <div className="what">
        <h2>Pasos de hoy</h2>
        {steps === null ? (
          <p className="muted">Míralos en tu reloj y anótalos.</p>
        ) : (
          <p className="count">{formatSteps(steps)}</p>
        )}
      </div>
      <button
        className="button secondary"
        type="button"
        aria-label={steps === null ? 'Anotar pasos' : 'Corregir pasos'}
        onClick={() => setNoting(true)}
      >
        {steps === null ? 'Anotar' : 'Corregir'}
      </button>
      {noting && <StepsSheet onClose={() => setNoting(false)} />}
    </section>
  );
}
