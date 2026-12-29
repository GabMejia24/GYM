import { type ReactNode, type Ref, useId } from 'react';
import type { Problem } from '@/training/entry';

type Field = {
  value: string;
  /** Its accessible name, and what is written under the number. */
  name: string;
  caption: string;
  /** What − and + say they change. */
  noun: string;
  inputRef: Ref<HTMLInputElement>;
  onType: (text: string) => void;
  onStep: (direction: 1 | -1) => void;
};

type Props = {
  /** "Serie 2 de 3". */
  title: string;
  goal: string;
  weight: Field;
  reps: Field;
  /** Why it could not be noted. */
  problem: Problem | null;
  /** Enter in a field. */
  onEnter: () => void;
  ref: Ref<HTMLDivElement>;
  children?: ReactNode;
};

/** The set to note or correct: weight and repetitions, already filled in. */
export function SetEditor({ title, goal, weight, reps, problem, onEnter, ref, children }: Props) {
  const message = useId();

  return (
    <div className="now" ref={ref}>
      <div className="now-title">
        <h2 tabIndex={-1}>{title}</h2>
        <span className="muted">{goal}</span>
      </div>
      <NumberStepper {...weight} onEnter={onEnter} mode="decimal" invalid={problem?.field === 'weight' ? message : undefined} />
      <NumberStepper {...reps} onEnter={onEnter} mode="numeric" invalid={problem?.field === 'reps' ? message : undefined} />
      {problem && (
        <p id={message} className="message" role="alert">
          {problem.text}
        </p>
      )}
      {children}
    </div>
  );
}

/** − number +, where the number can also be typed. */
export function NumberStepper({
  value,
  name,
  caption,
  noun,
  inputRef,
  onType,
  onStep,
  onEnter,
  mode,
  invalid,
}: Field & { onEnter: () => void; mode: 'decimal' | 'numeric'; invalid?: string }) {
  return (
    <div className="step">
      <button type="button" aria-label={`Menos ${noun}`} onClick={() => onStep(-1)}>
        −
      </button>
      <label>
        <input
          ref={inputRef}
          value={value}
          inputMode={mode}
          enterKeyHint="done"
          autoComplete="off"
          placeholder="0"
          aria-label={name}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            // Or the same press would go on to press what takes the focus.
            event.preventDefault();
            onEnter();
          }}
          onChange={(event) => onType(event.target.value)}
        />
        <span aria-hidden="true">{caption}</span>
      </label>
      <button type="button" aria-label={`Más ${noun}`} onClick={() => onStep(1)}>
        +
      </button>
    </div>
  );
}
