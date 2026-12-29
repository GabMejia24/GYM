import type { Ref } from 'react';
import { useId } from 'react';

type Props = {
  value: string;
  min: string;
  max: string;
  onChange: (value: string) => void;
  problem: string;
  ref: Ref<HTMLInputElement>;
};

export function DateField({ value, min, max, onChange, problem, ref }: Props) {
  const message = useId();
  return (
    <>
      <label className="field">
        <span>Fecha</span>
        <input
          ref={ref}
          type="date"
          value={value}
          min={min}
          max={max}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? message : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {problem && (
        <p id={message} className="message" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
