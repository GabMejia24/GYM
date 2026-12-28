import type { ReactNode } from 'react';
import { Options, Stepper } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import { formatRest } from '@/gym/labels';
import { MAX_REST, REST_STEP, stepped } from '@/gym/plan';
import type { Exercise, SessionItem } from '@/gym/types';
import { Sheet } from '@/ui/Sheet';

const MAX_REPS = 600;

const WORDS = {
  reps: { step: 1, min: 'Repeticiones mínimas', max: 'Repeticiones máximas' },
  seconds: { step: 5, min: 'Segundos mínimos', max: 'Segundos máximos' },
  meters: { step: 5, min: 'Metros mínimos', max: 'Metros máximos' },
} as const;

type Props = {
  item: SessionItem;
  exercise: Exercise;
  /** Its place in the session, from 1, among `count`. */
  position: number;
  count: number;
  /** Whether it is saved, shown here because the sheet covers the screen. */
  children: ReactNode;
  onChange: (item: SessionItem) => void;
  onMove: (direction: 1 | -1) => void;
  onRemove: () => void;
  onClose: () => void;
};

/** What one exercise of a session asks for, and its place in it. */
export function ItemSheet({ item, exercise, position, count, children, onChange, onMove, onRemove, onClose }: Props) {
  const first = position === 1;
  const last = position === count;
  const usual = useGym().settings.restSeconds;
  const words = WORDS[exercise.measure];
  const rest = item.restSeconds;

  // Each end of the range drags the other one with it.
  const setMin = (repsMin: number) => onChange({ ...item, repsMin, repsMax: Math.max(item.repsMax, repsMin) });
  const setMax = (repsMax: number) => onChange({ ...item, repsMax, repsMin: Math.min(item.repsMin, repsMax) });

  const range = (label: string, value: number, set: (value: number) => void) => (
    <div className="setting">
      <span aria-hidden="true">{label}</span>
      <Stepper
        label={label}
        noun={label.toLowerCase()}
        text={value}
        atMin={value <= 1}
        atMax={value >= MAX_REPS}
        onLess={() => set(stepped(value, words.step, -1, 1, MAX_REPS))}
        onMore={() => set(stepped(value, words.step, 1, 1, MAX_REPS))}
      />
    </div>
  );

  return (
    <Sheet title={exercise.name} onClose={onClose}>
      <div className="stack">
        {children}
        {range(words.min, item.repsMin, setMin)}
        {range(words.max, item.repsMax, setMax)}
        <Options
          label="Descanso"
          options={[
            { value: 'usual', label: 'El habitual' },
            { value: 'own', label: 'Propio' },
          ]}
          value={rest === null ? 'usual' : 'own'}
          onChange={(value) => onChange({ ...item, restSeconds: value === 'usual' ? null : (rest ?? usual) })}
        />
        {rest === null ? (
          <p className="muted">El habitual: {formatRest(usual)}</p>
        ) : (
          <div className="setting">
            <span aria-hidden="true">Descanso propio</span>
            <Stepper
              label="Descanso propio"
              noun="descanso"
              text={formatRest(rest)}
              atMin={rest <= 0}
              atMax={rest >= MAX_REST}
              onLess={() => onChange({ ...item, restSeconds: stepped(rest, REST_STEP, -1, 0, MAX_REST) })}
              onMore={() => onChange({ ...item, restSeconds: stepped(rest, REST_STEP, 1, 0, MAX_REST) })}
            />
          </div>
        )}
        {/* A live region, so that moving it is announced. */}
        <p role="status" className="muted">
          Posición {position} de {count}
        </p>
        <div className="buttons pair">
          <button
            className="button secondary"
            type="button"
            aria-disabled={first}
            onClick={first ? undefined : () => onMove(-1)}
          >
            Subir
          </button>
          <button
            className="button secondary"
            type="button"
            aria-disabled={last}
            onClick={last ? undefined : () => onMove(1)}
          >
            Bajar
          </button>
        </div>
        <button className="button secondary large" type="button" onClick={onRemove}>
          Quitar
        </button>
      </div>
    </Sheet>
  );
}
