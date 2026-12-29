import { type FormEvent, useRef, useState } from 'react';
import { ErrorText, Options } from '@/gym/fields';
import { formatNumber } from '@/gym/labels';
import { useToday } from '@/gym/useToday';
import { activityName, ACTIVITIES, lengthText } from '@/training/activities';
import { dateProblem, dayName, earliestDay } from '@/training/days';
import { DateField } from '@/training/sheets/DateField';
import { NumberField } from '@/training/sheets/NumberField';
import { useTraining } from '@/training/TrainingProvider';
import type { Activity, Cardio } from '@/training/types';
import { localDate } from '@/training/workout';
import { ConfirmSheet } from '@/ui/ConfirmSheet';
import { Sheet } from '@/ui/Sheet';

const MAX_MINUTES = 1440;

type Props = {
  /** The entry to correct; without one a new one is noted. */
  entry?: Cardio;
  historyOp?:string;
  /** What a new one starts with. `id` is given when it takes the place of the stopwatch's. */
  start?: { activity: Activity; date?: string; id?: string };
  /** For one that takes the place of the stopwatch's: whether that stopwatch is still there. */
  stillThere?: () => boolean;
  /** Once the phone has it. */
  onSaved?: () => void;
  /** What to say of what was done. */
  onDone: (text: string) => void;
  onClose: () => void;
};

export function MinutesSheet({ entry, historyOp, start, stillThere, onSaved, onDone, onClose }: Props) {
  const { saveCardio, cardioNow } = useTraining();
  const today = useToday();
  // One for as long as the sheet is open, so that saving twice notes one.
  const [id] = useState(() => entry?.id ?? start?.id ?? crypto.randomUUID());
  const [first] = useState(() => ({
    activity: entry?.activity ?? start!.activity,
    minutes: entry ? String(Math.max(1, Math.round(entry.seconds / 60))) : '',
    date: entry?.date ?? start!.date ?? localDate(new Date()),
  }));
  const [activity, setActivity] = useState(first.activity);
  const [minutes, setMinutes] = useState(first.minutes);
  const [date, setDate] = useState(first.date);
  const [problem, setProblem] = useState<{ field: 'minutes' | 'date'; text: string }>();
  const [deleting, setDeleting] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const minutesField = useRef<HTMLInputElement>(null);
  const dateField = useRef<HTMLInputElement>(null);
  const typed = activity !== first.activity || minutes !== first.minutes || date !== first.date;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (entry && !typed) return onClose();
    const count = /^\d+$/.test(minutes.trim()) ? Number(minutes) : 0;
    if (count < 1 || count > MAX_MINUTES) {
      setProblem({ field: 'minutes', text: `Escribe los minutos, de 1 a ${formatNumber(MAX_MINUTES)}.` });
      minutesField.current!.focus();
      return;
    }
    // An entry keeps the day it already has, however old.
    const wrong = entry && date === first.date ? '' : dateProblem(date, new Date());
    if (wrong) {
      setProblem({ field: 'date', text: wrong });
      dateField.current!.focus();
      return;
    }
    // It may have been deleted, or the stopwatch ended, since the sheet was opened.
    const now = entry && (cardioNow(id) ?? (historyOp ? entry : undefined));
    const gone = entry ? !now && GONE : stillThere && !stillThere() && ENDED;
    if (gone) {
      onDone(gone);
      onClose();
      return;
    }
    let next: Cardio;
    if (now) {
      // Only what was changed here goes over the entry. Minutes left alone keep the stopwatch's exact time.
      next = { ...now };
      if (activity !== first.activity) next.activity = activity;
      if (minutes !== first.minutes) Object.assign(next, { seconds: count * 60, manual: true });
      if (date !== first.date) Object.assign(next, { date, startedAt: startOf(date) });
    } else {
      next = { id, activity, date, startedAt: startOf(date), seconds: count * 60, manual: true, deleted: false };
    }
    // Kept open, to try again.
    if (!saveCardio(next,historyOp)) return setUnsaved(true);
    onSaved?.();
    onDone(`${entry ? 'Cambios guardados' : 'Cardio guardado'}: ${describe(next)}.`);
    onClose();
  }

  const earliest = earliestDay(today);

  return (
    <>
      <Sheet
        title={entry ? 'Corregir cardio' : 'Anotar cardio'}
        onClose={onClose}
        keep={typed}
        // Noting by hand, the minutes are what is typed; correcting, it may be anything.
        first={entry ? undefined : minutesField}
      >
        <form className="stack" onSubmit={submit} noValidate>
          <Options label="Actividad" options={ACTIVITIES} value={activity} onChange={setActivity} />
          <NumberField
            label="Minutos"
            value={minutes}
            onChange={setMinutes}
            problem={problem?.field === 'minutes' ? problem.text : ''}
            ref={minutesField}
          />
          <DateField
            value={date}
            min={entry && entry.date < earliest ? entry.date : earliest}
            max={localDate(today)}
            onChange={setDate}
            problem={problem?.field === 'date' ? problem.text : ''}
            ref={dateField}
          />
          <ErrorText>{unsaved ? NOT_KEPT : ''}</ErrorText>
          <button className="button large" type="submit">
            {entry ? 'Guardar cambios' : 'Guardar cardio'}
          </button>
          {entry && (
            <button className="link" type="button" onClick={() => setDeleting(true)}>
              Borrar
            </button>
          )}
        </form>
      </Sheet>
      {entry && deleting && (
        <ConfirmSheet
          title="Borrar cardio"
          text={`Se borra ${activityName(entry.activity)}, ${lengthText(entry)}, ${dayPhrase(entry.date, today)}.`}
          action="Borrar"
          onConfirm={() => {
            onDone(saveCardio({ ...entry, deleted: true },historyOp) ? `Cardio borrado: ${describe(entry)}.` : NOT_DELETED);
            onClose();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  );
}

export const GONE = 'Ese cardio ya se había borrado. No se guardó nada.';
const ENDED = 'Ese cronómetro ya se había terminado, así que no se anotó nada.';
const NOT_KEPT =
  'No se pudo guardar en este teléfono, así que no se anotó nada. Libera espacio e inténtalo otra vez.';
const NOT_DELETED = 'No se pudo borrar: este teléfono no está guardando. El cardio sigue como estaba.';

const describe = (entry: Cardio) => `${activityName(entry.activity)}, ${lengthText(entry)}`;

/** Now for today, so that it lists as the latest; another day has no time of its own, so noon. */
const startOf = (date: string) =>
  (date === localDate(new Date()) ? new Date() : new Date(`${date}T12:00`)).toISOString();

function dayPhrase(date: string, today: Date) {
  const day = dayName(date, today);
  return day === 'Hoy' || day === 'Ayer' ? `de ${day.toLowerCase()}` : `del ${day.toLowerCase()}`;
}
