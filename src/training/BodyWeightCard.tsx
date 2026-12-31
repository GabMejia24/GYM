import { useState } from 'react';
import { useGym } from '@/gym/GymProvider';
import { formatWeight } from '@/gym/labels';
import { useToday } from '@/gym/useToday';
import { inUnit } from '@/training/bodyWeight';
import { LineChart, shortDay } from '@/training/LineChart';
import { offset } from '@/training/progress';
import { BodyWeightSheet } from '@/training/sheets/BodyWeightSheet';
import { useTraining } from '@/training/TrainingProvider';
import { localDate } from '@/training/workout';

export function BodyWeightCard() {
  const { unit } = useGym().settings;
  const { bodyWeight } = useTraining();
  const today = localDate(useToday());
  const [noting, setNoting] = useState(false);
  const [all, setAll] = useState(false);
  const start = offset(today, -83);
  const days = bodyWeight.map((day) => ({ date: day.date, value: inUnit(day, unit) }));
  const points = days.filter((day) => all || day.date >= start);
  const last = days.at(-1);
  const change = points.length > 1 ? Math.round((points.at(-1)!.value - points[0]!.value) * 10) / 10 : null;

  return (
    <section className="card stack">
      <div className="progress-line">
        <h2>Peso corporal</h2>
        <button className="button secondary" type="button" aria-label="Anotar peso corporal" onClick={() => setNoting(true)}>
          Anotar
        </button>
      </div>
      {!last && <p className="muted">Anota tu peso cuando quieras y verás aquí cómo cambia.</p>}
      {last && (
        <>
          <div className="progress-line">
            <strong className="progress-number">{formatWeight(last.value, unit)}</strong>
            <span className="muted">{last.date === today ? 'Hoy' : shortDay(last.date)}</span>
          </div>
          <div className="progress-line">
            <span>{all ? 'Todo lo anotado' : 'Últimas 12 semanas'}</span>
            <button className="link" type="button" onClick={() => setAll(!all)}>
              {all ? 'Ver 12 semanas' : 'Ver todo'}
            </button>
          </div>
          {points.length ? (
            <LineChart points={points} label="Peso corporal por día" text={(value) => formatWeight(value, unit)} />
          ) : (
            <p>Sin pesos en este periodo.</p>
          )}
          {change !== null && (
            <p className="muted">
              {change > 0 ? '+' : ''}
              {formatWeight(change, unit)} en este periodo.
            </p>
          )}
        </>
      )}
      {noting && <BodyWeightSheet onClose={() => setNoting(false)} />}
    </section>
  );
}
