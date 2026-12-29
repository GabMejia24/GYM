import { Link } from 'react-router';
import { useRef, useState } from 'react';
import { Options } from '@/gym/fields';
import { formatNumber } from '@/gym/labels';
import { useToday } from '@/gym/useToday';
import { isRepeatTap } from '@/lib/tap';
import { Screen } from '@/screens/Screen';
import { ACTIVITIES, activityName, lengthText } from '@/training/activities';
import { clockText } from '@/training/clockText';
import { dayName } from '@/training/days';
import { SavingWarning } from '@/training/SavingWarning';
import { GONE, MinutesSheet } from '@/training/sheets/MinutesSheet';
import { StepsCard } from '@/training/StepsCard';
import { useTraining } from '@/training/TrainingProvider';
import type { Activity, Cardio } from '@/training/types';
import { useStopwatch } from '@/training/useStopwatch';
import { ConfirmSheet } from '@/ui/ConfirmSheet';
import { Sheet } from '@/ui/Sheet';

/** Shorter than this is more likely a mistake than training. */
const SHORT_S = 10;
/** As many as the server reads again. */
const LISTED = 20;
/** Longer than this it was likely left running. */
const LONG_S = 4 * 60 * 60;
/** The most an entry can be. */
const MAX_S = 24 * 60 * 60;

type Asking = { kind: 'discard' | 'short' | 'long' | 'right'; entry: Cardio };

export function CardioScreen() {
  const { cardio, saveCardio, persisted } = useTraining();
  const stopwatch = useStopwatch();
  const today = useToday();
  const [picked, setPicked] = useState<Activity>('walk');
  const [byHand, setByHand] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [asking, setAsking] = useState<Asking>();
  const [said, setSaid] = useState('');
  const [notKept, setNotKept] = useState(false);
  const lastTap = useRef<number>(undefined);
  const going = stopwatch.activity !== null;
  const activity = stopwatch.activity ?? picked;
  const edited = cardio.find((c) => c.id === editing);
  // Deleted elsewhere with its sheet open. Deleting it here closes the sheet in the same step.
  if (editing && !edited) {
    setEditing(undefined);
    setSaid(GONE);
  }

  /** Whether the stopwatch is still the one asked about, and still too short to keep. */
  function stillShort(id: string) {
    const now = stopwatch.peek();
    return now?.id === id && now.seconds < SHORT_S;
  }
  // It goes on behind the question, and another tab may end it: then there is nothing to ask.
  if (asking?.kind === 'short' && !stillShort(asking.entry.id)) setAsking(undefined);

  /** The buttons change under the finger, so a second quick tap is not a tap on the new one. */
  const once = (action: () => void) => (event: { timeStamp: number }) => {
    if (isRepeatTap(event.timeStamp, lastTap.current)) return;
    lastTap.current = event.timeStamp;
    action();
  };

  function save(asked?: Cardio) {
    const done = stopwatch.finish(saveCardio, asked);
    if (!done) return;
    const { entry, stored } = done;
    setNotKept(!stored);
    setSaid(stored ? `Cardio guardado: ${activityName(entry.activity)}, ${lengthText(entry)}.` : '');
  }

  function finish() {
    const entry = stopwatch.peek();
    // Ended in another tab: finishing only brings the screen up to date.
    if (!entry) return save();
    if (entry.seconds < SHORT_S) setAsking({ kind: 'short', entry });
    else if (entry.seconds > LONG_S) setAsking({ kind: 'long', entry });
    else save();
  }

  /** Ends the stopwatch that was asked about, not one started since, such as in another tab. */
  function drop(id: string) {
    if (stopwatch.peek()?.id === id) stopwatch.discard();
  }

  return (
    <Screen title="Cardio">
      {/* The provider's own notice covers what waits to be sent. */}
      {!stopwatch.persisted && persisted && <SavingWarning />}
      <div className="card stack">
        <Options
          label="Actividad"
          options={ACTIVITIES}
          value={activity}
          onChange={setPicked}
          disabled={going}
        />
        <p className="stopwatch" role="timer" aria-label="Tiempo de cardio">
          {clockText(stopwatch.seconds)}
        </p>
        {going && !stopwatch.running && <p className="muted paused">En pausa</p>}
        {notKept && going && (
          <p className="message" role="alert">
            No se pudo guardar en este teléfono. El cronómetro queda en pausa: toca Terminar para intentarlo otra vez.
          </p>
        )}
        {/* The same two buttons throughout, so that the focus stays on the one tapped. */}
        <div className={going ? 'watch going' : 'watch'}>
          <button
            className={going ? 'button secondary large' : 'button large'}
            type="button"
            onClick={once(() => {
              setNotKept(false);
              if (!going) {
                setSaid('');
                stopwatch.start(picked);
              } else if (stopwatch.running) stopwatch.pause();
              else stopwatch.resume();
            })}
          >
            {!going ? 'Empezar' : stopwatch.running ? 'Pausar' : 'Seguir'}
          </button>
          <button
            className={going ? 'button large' : 'button secondary large'}
            type="button"
            onClick={once(() => {
              if (going) return finish();
              setSaid('');
              setByHand(true);
            })}
          >
            {going ? 'Terminar' : 'Anotar minutos a mano'}
          </button>
        </div>
        {going && !stopwatch.running && <button className="link" onClick={()=>{
          const entry=stopwatch.peek();
          if(entry) setAsking({kind:'discard',entry});
        }}>Descartar cronómetro</button>}
        {going && !stopwatch.running && !stopwatch.persisted &&
          <p role="alert">La pausa solo está en memoria. Si cierras la app, el tiempo puede seguir corriendo.</p>}
        <p className="muted said" role="status">
          {said}
        </p>
      </div>
      <StepsCard />
      <section className="card recent">
        <h2 id="recent">Últimos</h2>
        <Link className="history-link" to="/cardio/historial">Ver todo</Link>
        {cardio.length ? (
          <>
            <ul className="rows" aria-labelledby="recent">
              {cardio.slice(0, LISTED).map((entry) => (
                <li key={entry.id}>
                  <button
                    className="entry-row"
                    type="button"
                    onClick={() => {
                      setSaid('');
                      setEditing(entry.id);
                    }}
                  >
                    <span className="what">
                      <span className="name">{activityName(entry.activity)}</span>
                      <small>{dayName(entry.date, today)}</small>
                    </span>
                    <span className="length">{lengthText(entry)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="muted tip">Toca uno para corregirlo o borrarlo.</p>
            {cardio.length >= LISTED && <p className="muted tip">Se ven los {LISTED} más recientes.</p>}
          </>
        ) : (
          <p className="empty">Todavía no has anotado cardio.</p>
        )}
      </section>
      {byHand && <MinutesSheet start={{ activity: picked }} onDone={setSaid} onClose={() => setByHand(false)} />}
      {edited && (
        <MinutesSheet key={edited.id} entry={edited} onDone={setSaid} onClose={() => setEditing(undefined)} />
      )}
      {asking?.kind==='discard' && <ConfirmSheet title="¿Descartar cronómetro?"
        text="Se perderá el tiempo de esta actividad." action="Descartar"
        onConfirm={()=>drop(asking.entry.id)} onClose={()=>setAsking(undefined)}/>}
      {asking?.kind === 'short' && (
        <ConfirmSheet
          title="Muy corto"
          text="Duró menos de 10 segundos, así que no se guarda."
          action="Descartar"
          onConfirm={() => {
            // Looked at again: time has passed since what is on screen was drawn.
            if (stillShort(asking.entry.id)) stopwatch.discard();
          }}
          onClose={() => setAsking(undefined)}
        />
      )}
      {asking?.kind === 'long' && (
        <LongSheet
          entry={asking.entry}
          onSave={() => {
            setAsking(undefined);
            // As long as the button said, however long the sheet stayed open.
            save(asking.entry);
          }}
          onRight={() => setAsking({ kind: 'right', entry: asking.entry })}
          onDiscard={() => {
            setAsking(undefined);
            drop(asking.entry.id);
          }}
          onClose={() => setAsking(undefined)}
        />
      )}
      {asking?.kind === 'right' && (
        <MinutesSheet
          start={{ activity: asking.entry.activity, date: asking.entry.date, id: asking.entry.id }}
          stillThere={() => stopwatch.peek()?.id === asking.entry.id}
          onSaved={() => {
            setNotKept(false);
            drop(asking.entry.id);
          }}
          onDone={setSaid}
          onClose={() => setAsking(undefined)}
        />
      )}
    </Screen>
  );
}

type LongProps = {
  entry: Cardio;
  onSave: () => void;
  onRight: () => void;
  onDiscard: () => void;
  onClose: () => void;
};

/** For a stopwatch that was likely left running: what it says is saved only if the user says so. */
function LongSheet({ entry, onSave, onRight, onDiscard, onClose }: LongProps) {
  const minutes = Math.round(entry.seconds / 60);
  const fits = entry.seconds <= MAX_S;

  return (
    <Sheet title="¿Se quedó andando?" onClose={onClose}>
      <div className="stack">
        <p className="name">
          El cronómetro lleva {Math.floor(minutes / 60)} h {minutes % 60} min.
          {!fits && ' Un cardio no puede pasar de 24 horas.'}
        </p>
        <button className="button large" type="button" onClick={onRight}>
          Anotar los minutos a mano
        </button>
        {fits && (
          <button className="button secondary large" type="button" onClick={onSave}>
            Guardar {formatNumber(minutes)} min
          </button>
        )}
        <button className="link" type="button" onClick={onDiscard}>
          Descartar
        </button>
      </div>
    </Sheet>
  );
}
