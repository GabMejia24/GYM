import { type ReactNode, type Ref, useId } from 'react';

type TextFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  placeholder?: string;
  disabled?: boolean;
  /** Why what is typed cannot be saved. Whoever sets it also moves the focus here, through `ref`. */
  problem?: string;
  ref?: Ref<HTMLInputElement>;
};

export function TextField({ label, value, onChange, problem, ref, ...input }: TextFieldProps) {
  const id = useId();
  const message = `${id}-problem`;
  return (
    <>
      <label className="field">
        <span>{label}</span>
        <input
          {...input}
          ref={ref}
          value={value}
          autoComplete="off"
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

export function TextArea({
  label,
  value,
  onChange,
  maxLength,
}: Pick<TextFieldProps, 'label' | 'value' | 'onChange' | 'maxLength'>) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea rows={2} value={value} maxLength={maxLength} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function Options<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Why it cannot change, or what changing it does. */
  hint?: string;
}) {
  const id = useId();
  return (
    <fieldset className="options" disabled={disabled} aria-describedby={hint ? id : undefined}>
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {hint && (
        <p id={id} className="muted hint">
          {hint}
        </p>
      )}
    </fieldset>
  );
}

export function Check({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  const box = (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        aria-describedby={hint ? id : undefined}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
  return hint ? (
    <div>
      {box}
      <p id={id} className="muted hint">
        {hint}
      </p>
    </div>
  ) : (
    box
  );
}

/**
 * − value +. At a limit the button stays focusable and does nothing: a disabled one would
 * drop the focus.
 */
export function Stepper({
  label,
  noun,
  text,
  atMin,
  atMax,
  onLess,
  onMore,
}: {
  /** Names the group. */
  label: string;
  /** What the buttons say they change. */
  noun: string;
  text: string | number;
  atMin: boolean;
  atMax: boolean;
  onLess: () => void;
  onMore: () => void;
}) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Menos ${noun}`} aria-disabled={atMin} onClick={atMin ? undefined : onLess}>
        −
      </button>
      <output>{text}</output>
      <button type="button" aria-label={`Más ${noun}`} aria-disabled={atMax} onClick={atMax ? undefined : onMore}>
        +
      </button>
    </div>
  );
}

export function SaveButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button className="button large" type="submit" disabled={busy}>
      {busy ? 'Guardando' : children}
    </button>
  );
}

export function ErrorText({ children }: { children: string }) {
  return children ? (
    <p className="message" role="alert">
      {children}
    </p>
  ) : null;
}
