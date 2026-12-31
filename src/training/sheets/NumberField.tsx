import { type Ref, useId } from 'react';

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  problem: string;
  ref: Ref<HTMLInputElement>;
  decimal?: boolean;
};

/** A large field for one number, with the number pad. */
export function NumberField({ label, value, onChange, problem, ref, decimal = false }: Props) {
  const message = useId();
  return (
    <>
      <label className="field big-number">
        <span>{label}</span>
        <input
          ref={ref}
          inputMode={decimal ? 'decimal' : 'numeric'}
          autoComplete="off"
          placeholder="0"
          value={value}
          // What is typed takes the place of what there was.
          onFocus={(event) => event.target.select()}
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
