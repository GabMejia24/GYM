import { useEffect, useRef, useState } from 'react';
import { LeaveButton } from '@/auth/LeaveButton';
import { BackupCard } from '@/gym/BackupCard';
import { ErrorText, Options, Stepper } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import { formatNumber, formatRest } from '@/gym/labels';
import { MAX_REST, REST_STEP, stepped } from '@/gym/plan';
import type { Unit } from '@/gym/types';
import { Screen } from '@/screens/Screen';
import { NumberStepper } from '@/training/SetEditor';
import { written } from '@/training/setText';
import { MAX_WEIGHT, parseWeight } from '@/training/weights';

/** As the server has them. */
const MAX_DISCS = 12;
const BAR_STEP = { lb: 5, kg: 2.5 };

export function SettingsScreen() {
  const { drafts, settings, settingsDraft, readAt } = useGym();
  // A message shown here has been seen: it does not follow to other screens.
  const onScreen = useRef(false);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
      // Later, to tell leaving from React mounting the effects twice.
      queueMicrotask(() => {
        if (!onScreen.current && settingsDraft.message()) settingsDraft.dismiss();
      });
    };
  }, [settingsDraft]);
  const { unit, restSeconds: rest } = settings;

  // Only in memory: signing out drops them.
  const lost = drafts.unsaved().map((entry) => entry.draft.name);
  if (settingsDraft.pending()) lost.push('tus ajustes');
  const bar = settings.bars[unit];
  const discs = [...settings.plates[unit]].sort((a, b) => b - a);

  // The bar and discs of a unit are saved together, so changing one of them over the copy of the phone
  // could bring back the other as it was before it was changed elsewhere.
  const unread = readAt === 0;
  // The settings as they are now, not as they were last painted: a bar may be saved on its way out.
  const painted = useRef(settings);
  painted.current = settings;
  const barNow = (of: Unit) => (settingsDraft.pending() ?? painted.current).bars[of];
  const setBar = (of: Unit, next: number) => {
    const now = settingsDraft.pending() ?? painted.current;
    if (next !== now.bars[of]) settingsDraft.change({ ...now, bars: { ...now.bars, [of]: next } }, of);
  };
  const setDiscs = (next: number[]) =>
    settingsDraft.change({ ...settings, plates: { ...settings.plates, [unit]: next } }, unit);

  const setRest = (direction: 1 | -1) =>
    settingsDraft.change({ ...settings, restSeconds: stepped(rest, REST_STEP, direction, 0, MAX_REST) });

  return (
    <Screen title="Ajustes">
      <div className="stack">
        <div className="card stack">
          <Options
            label="Unidad de peso"
            options={[
              { value: 'lb', label: 'Libras' },
              { value: 'kg', label: 'Kilos' },
            ]}
            value={unit}
            onChange={(next) => next !== unit && settingsDraft.change({ ...settings, unit: next })}
          />
          <p className="muted">Tus pesos anotados no cambian, solo cómo se muestran.</p>
        </div>
        <div className="card setting">
          <span aria-hidden="true">Descanso habitual</span>
          <Stepper
            label="Descanso habitual"
            noun="descanso"
            text={formatRest(rest)}
            atMin={rest <= 0}
            atMax={rest >= MAX_REST}
            onLess={() => setRest(-1)}
            onMore={() => setRest(1)}
          />
        </div>
        {unread && <p className="muted">La barra y los discos se pueden cambiar cuando se lean. Hace falta conexión.</p>}
        <fieldset className="unboxed" disabled={unread}>
          {/* Keyed, so that what is typed for one unit does not pass to the other. */}
          <Bar key={`bar-${unit}`} unit={unit} bar={bar} barNow={barNow} onChange={setBar} />
          <Discs key={unit} unit={unit} discs={discs} onChange={setDiscs} />
        </fieldset>
        <ErrorText>{settingsDraft.message()}</ErrorText>
        <BackupCard />
        <LeaveButton className="button secondary large" lost={lost} />
      </div>
    </Screen>
  );
}

type BarProps = {
  unit: Unit;
  bar: number;
  barNow: (unit: Unit) => number;
  onChange: (unit: Unit, bar: number) => void;
};

/**
 * What the bar weighs, in one unit: typed, or in steps. Typed, it is saved on leaving it or with Enter, or
 * as it goes from the screen.
 */
function Bar({ unit, bar, barNow, onChange }: BarProps) {
  const [typed, setTyped] = useState<string | null>(null);
  /** The same, for when it goes without a blur, such as with the Back gesture. */
  const waiting = useRef<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const text = typed ?? written(bar);

  function type(value: string | null) {
    waiting.current = value;
    setTyped(value);
    setWrong(false);
  }

  function set(next: number) {
    type(null);
    if (next !== barNow(unit)) onChange(unit, next);
  }

  const leave = useRef(() => {});
  leave.current = () => {
    const found = waiting.current === null ? null : read(waiting.current);
    waiting.current = null;
    if (found !== null) onChange(unit, found);
  };
  useEffect(() => () => leave.current(), []);

  function save() {
    if (typed === null) return;
    const found = read(typed);
    if (found === null) return setWrong(true);
    set(found);
  }

  const units = unit === 'kg' ? 'kilos' : 'libras';

  return (
    <div
      className="card stack"
      // Not on the way to − or +, which go on from what is typed.
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && save()}
    >
      <h2 className="discs-title">Barra</h2>
      <NumberStepper
        value={text}
        name={`Peso de la barra en ${units}`}
        caption={units}
        noun="barra"
        mode="decimal"
        inputRef={field}
        invalid={wrong ? 'bar-problem' : undefined}
        onType={type}
        onStep={(direction) => set(stepped(read(text) ?? bar, BAR_STEP[unit], direction, 0, MAX_WEIGHT))}
        onEnter={save}
      />
      {wrong && (
        <p id="bar-problem" className="message" role="alert">
          Escribe cuánto pesa la barra, de 0 a {formatNumber(MAX_WEIGHT)}.
        </p>
      )}
    </div>
  );
}

/** Null when it is not a weight. Empty is not one, and 0 is. */
function read(value: string) {
  const found = parseWeight(value);
  return typeof found === 'number' ? found : null;
}

/** The discs there are for the bar, in one unit. */
function Discs({ unit, discs, onChange }: { unit: Unit; discs: number[]; onChange: (discs: number[]) => void }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  function add() {
    const size = parseWeight(text);
    const wrong =
      typeof size !== 'number' || size <= 0
        ? 'Escribe cuánto pesa el disco.'
        : discs.includes(size)
          ? 'Ese disco ya está.'
          : discs.length >= MAX_DISCS
            ? `Caben hasta ${MAX_DISCS} discos distintos.`
            : '';
    setProblem(wrong);
    if (wrong) return field.current!.focus();
    onChange([...discs, size as number].sort((a, b) => b - a));
    setText('');
  }

  return (
    <div className="card stack">
      <h2 className="discs-title" ref={heading} tabIndex={-1}>
        Discos
      </h2>
      <p className="muted">Los que puedes poner en la barra. Cada unidad guarda la suya y los suyos.</p>
      {discs.length ? (
        <ul className="discs" aria-label={`Discos en ${unit}`}>
          {discs.map((disc) => (
            <li key={disc}>
              <button
                type="button"
                aria-label={`Quitar disco de ${formatNumber(disc)} ${unit}`}
                onClick={() => {
                  // The button goes with its disc.
                  heading.current!.focus();
                  setProblem('');
                  onChange(discs.filter((d) => d !== disc));
                }}
              >
                {formatNumber(disc)} {unit} <span aria-hidden="true">✕</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">No hay discos.</p>
      )}
      <form
        className="add-disc"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <label className="field">
          <span>Disco nuevo ({unit})</span>
          <input
            ref={field}
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? 'disc-problem' : undefined}
            onChange={(event) => {
              setProblem('');
              setText(event.target.value);
            }}
          />
        </label>
        <button className="button secondary" type="submit">
          Añadir disco
        </button>
      </form>
      {problem && (
        <p id="disc-problem" className="message" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
