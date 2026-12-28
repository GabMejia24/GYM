import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Check, ErrorText, Options, SaveButton, TextArea, TextField } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import { EQUIPMENT_LABEL, MUSCLE_LABEL } from '@/gym/labels';
import { measureInUse } from '@/gym/messages';
import type { Equipment, Exercise, Measure, Muscle } from '@/gym/types';
import { useSave } from '@/gym/useSave';

const options = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

const MUSCLES = options<Muscle>(MUSCLE_LABEL);
const EQUIPMENT = options<Equipment>(EQUIPMENT_LABEL);
const MEASURES = options<Measure>({ reps: 'Repeticiones', seconds: 'Segundos', meters: 'Metros' });

/** What a new one starts as, apart from its name. */
const BLANK = {
  muscle: 'chest',
  equipment: 'barbell',
  measure: 'reps',
  perSide: false,
  isBasic: false,
  note: '',
} as const;

const CHANGED = 'Este ejercicio cambió mientras lo editabas. Ciérralo y ábrelo de nuevo.';

/** What the form writes, to tell two states of an exercise apart. */
const written = (e: Omit<Exercise, 'id' | 'custom' | 'archived'>) =>
  JSON.stringify([e.name, e.muscle, e.equipment, e.measure, e.perSide, e.isBasic, e.note]);

type Props = {
  /** The one being edited; without it a new one is created. */
  initial?: Exercise;
  /** What a new one is called until something is typed. */
  name?: string;
  onSaved: (saved: Pick<Exercise, 'id' | 'measure'>) => void;
  /** So that whatever holds the form stays open while it saves. */
  onBusy?: (busy: boolean) => void;
  /** Whether what is on screen differs from `initial`, or from a new one. */
  onEdited?: (edited: boolean) => void;
  /** While true nothing can be written or saved, such as while the exercise is archived. */
  blocked?: boolean;
};

export function ExerciseForm({ initial, name: suggested = '', onSaved, onBusy, onEdited, blocked = false }: Props) {
  const { exercises, sessions } = useGym();
  // Their ranges are numbers in this measure, so it cannot change under them.
  const usedIn = sessions.filter((s) => s.items.some((item) => item.exerciseId === initial?.id)).map((s) => s.name);
  /** Everything sent from this form: any of it may have been saved without the answer arriving. */
  const [sent] = useState(() => new Set<string>());
  // Once per opened form, so that saving again never creates a second one.
  const [id] = useState(() => initial?.id ?? crypto.randomUUID());
  const start = initial ?? { ...BLANK, name: suggested };
  const [typed, setName] = useState(initial?.name);
  const name = typed ?? suggested;
  const [muscle, setMuscle] = useState<Muscle>(start.muscle);
  const [equipment, setEquipment] = useState<Equipment>(start.equipment);
  const [chosen, setMeasure] = useState<Measure>(start.measure);
  // Locked, also if that happened while the form was open: the saved one is what there is.
  const measure = usedIn.length ? (exercises.find((e) => e.id === initial?.id)?.measure ?? start.measure) : chosen;
  const [perSide, setPerSide] = useState<boolean>(start.perSide);
  const [isBasic, setIsBasic] = useState<boolean>(start.isBasic);
  const [note, setNote] = useState<string>(start.note);
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const { busy, error, setError, save } = useSave();

  const values = { name, muscle, equipment, measure, perSide, isBasic, note };
  const edited = written(values) !== written(start);

  useEffect(() => onBusy?.(busy), [busy, onBusy]);
  useEffect(() => onEdited?.(edited), [edited, onEdited]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (blocked) return;
    const missing = !name.trim();
    setProblem(missing ? 'Escribe un nombre.' : '');
    if (missing) {
      setError('');
      field.current!.focus();
      return;
    }
    // The database keeps the name trimmed.
    const sending = written({ ...values, name: name.trim() });
    // Sending the form would undo what changed meanwhile, unless it is what this form sent.
    const live = exercises.find((e) => e.id === initial?.id);
    if (
      initial &&
      live &&
      (live.archived !== initial.archived || ![written(initial), sending, ...sent].includes(written(live)))
    ) {
      setError(CHANGED);
      return;
    }
    sent.add(sending);
    void save(
      (api) => api.saveExercise({ id, ...values }),
      () => onSaved({ id, measure }),
    );
  }

  return (
    <form className="stack" onSubmit={submit}>
      <fieldset className="stack plain" disabled={blocked || busy}>
        <TextField
          label="Nombre"
          value={name}
          onChange={setName}
          maxLength={60}
          placeholder="Por ejemplo, Remo en máquina"
          problem={problem}
          ref={field}
        />
        <Options label="Músculo principal" options={MUSCLES} value={muscle} onChange={setMuscle} />
        <Options label="Con qué se hace" options={EQUIPMENT} value={equipment} onChange={setEquipment} />
        <button className="link more" type="button" aria-expanded={more} onClick={() => setMore(!more)}>
          Más opciones
        </button>
        {more && (
          <>
            <Options
              label="Medida"
              options={MEASURES}
              value={measure}
              onChange={setMeasure}
              disabled={usedIn.length > 0}
              hint={usedIn.length ? measureInUse(usedIn) : undefined}
            />
            <Check label="Por lado" checked={perSide} onChange={setPerSide} />
            <Check label="Es un ejercicio básico" checked={isBasic} onChange={setIsBasic} />
            <TextArea label="Nota" value={note} onChange={setNote} maxLength={500} />
          </>
        )}
        <ErrorText>{error}</ErrorText>
        <SaveButton busy={busy}>Guardar ejercicio</SaveButton>
      </fieldset>
    </form>
  );
}
