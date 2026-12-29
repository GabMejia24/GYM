import { useAccount } from '@/gym/GymProvider';
import type { OpenWorkout } from '@/gym/types';
import { readFinished } from './corrections';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useGym } from '@/gym/GymProvider';
import { stateOf, type WayOut } from '@/training/documents';
import { SavingWarning } from '@/training/SavingWarning';
import { takeOverText } from '@/training/takeOverText';
import { type Conflict, useTraining } from '@/training/TrainingProvider';
import { ConfirmSheet } from '@/ui/ConfirmSheet';

/** Sending takes a moment: only what takes longer is worth saying. */
const LATE_MS = 10_000;

function useLate(since: number | null) {
  const [late, setLate] = useState<number | null>(null);
  useEffect(() => {
    if (since === null) return;
    const timer = window.setTimeout(() => setLate(since), since + LATE_MS - Date.now());
    return () => window.clearTimeout(timer);
  }, [since]);
  return since !== null && late === since;
}

const LABEL: Record<WayOut, string> = {
  useLocal:'Usar lo de este teléfono',
  useRemote:'Dejar lo del otro',
  retry: 'Reintentar',
  takeOver: 'Continuar aquí',
  keepApart: 'Guardar como otro entreno',
  discard: 'Descartar',
};

const dayOf = (date: string) => new Date(`${date}T12:00`).toLocaleDateString('es', { day: 'numeric', month: 'long' });

function describe({ doc, ways }: Conflict, persisted: boolean): string {
  const what =
    doc.kind === 'workout'
      ? `el entreno de ${doc.body.sessionName} del ${dayOf(doc.body.date)}`
      : `${doc.kind === 'cardio' ? 'el cardio' : 'los pasos'} del ${dayOf(doc.body.date)}`;
  const What = what[0]!.toUpperCase() + what.slice(1);
  // Not said of what closing the app would take with it.
  const stays = persisted ? ' Sigue en este teléfono.' : '';
  if (!ways.length) return `${What} siguió en otro dispositivo. Podrás continuarlo aquí cuando resuelvas el otro.`;
  if (ways.includes('keepApart')) {
    return `${What} ya se cerró en otro dispositivo y no recibe lo anotado aquí.${stays}`;
  }
  if (ways.includes('takeOver')) return `${What} siguió en otro dispositivo. Lo anotado aquí no se ha enviado.`;
  if (ways.includes('retry')) {
    const verb = doc.kind === 'steps' ? 'No se pudieron enviar' : 'No se pudo enviar';
    return `${verb} ${what}.${stays}`;
  }
  return `${What} cambió o se borró en otro dispositivo, y lo de aquí ya no se puede enviar.`;
}

/** How sending goes: the state of the connection, what waits, and what needs the user. */
export function SyncNotices() {
  const { offline } = useGym();
  const training = useTraining();
  const late = useLate(training.pendingSince);
  const navigate = useNavigate();
  // A question is about one state of one document.
  const [asking, setAsking] = useState<{ kind: string; id: string; state: string; way: WayOut }>();
  const [noRoom, setNoRoom] = useState(false);
  // Gone when what it was about has been sorted out or changed meanwhile.
  const asked = training.conflict.find(
    ({ doc, ways }) =>
      doc.kind === asking?.kind && doc.id === asking.id && stateOf(doc) === asking.state && ways.includes(asking.way),
  );
  if (asking && !asked) setAsking(undefined);

  const toHeading = () => document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  const state = [offline && 'Sin conexión', late && 'Pendiente de enviar'].filter(Boolean).join(' · ');

  function confirmation({ doc }: Conflict, way: WayOut) {
    if (way === 'takeOver' && doc.kind === 'workout') {
      const { open } = training;
      if (open && open.id !== doc.id) {
        return {
          title: LABEL.takeOver,
          text: `Primero termina el entreno de ${open.sessionName} que tienes abierto aquí.`,
        };
      }
      return {
        ...takeOverText(doc.body.sessionName),
        onConfirm: () => {
          if (training.takeOver()) void navigate('/entrenar', { state: { resume: true } });
        },
      };
    }
    if (way === 'keepApart') {
      return {
        title: 'Guardar como otro entreno',
        text: 'Se guarda aparte, como un entreno nuevo. Algunas series pueden quedar en los dos entrenos.',
        action: LABEL.keepApart,
        onConfirm: () => {
          if (!training.keepApart(doc)) setNoRoom(true);
        },
      };
    }
    return {
      title: 'Descartar',
      text: 'Se borra de este teléfono lo que no se ha enviado y no se puede recuperar.',
      action: LABEL.discard,
      onConfirm: () => training.discardRefused(doc),
    };
  }

  return (
    <>
      {!training.persisted && <SavingWarning />}
      {training.conflict.map((conflict) => conflict.ways.includes('useLocal') ?
        <CorrectionNotice key={stateOf(conflict.doc)} conflict={conflict} /> : (
        <div key={`${conflict.doc.kind}:${conflict.doc.id}`} className="card notice">
          <p className="name" role="alert">
            {describe(conflict, training.persisted)}
          </p>
          <div className="buttons">
            {conflict.ways.map((way) => (
              <button
                key={way}
                className="link"
                type="button"
                onClick={() => {
                  const { kind, id } = conflict.doc;
                  if (way !== 'retry') return setAsking({ kind, id, state: stateOf(conflict.doc), way });
                  toHeading();
                  training.retry(conflict.doc);
                }}
              >
                {LABEL[way]}
              </button>
            ))}
          </div>
        </div>
      ))}
      {state && (
        <p className="sync notice muted" role="status">
          {state}
        </p>
      )}
      {noRoom && (
        <ConfirmSheet
          title={LABEL.keepApart}
          text="No hay espacio en este teléfono para guardarlo. Sigue como estaba."
          onClose={() => setNoRoom(false)}
        />
      )}
      {asked && asking && (
        <ConfirmSheet {...confirmation(asked, asking.way)} onClose={() => setAsking(undefined)} />
      )}
    </>
  );
}

function CorrectionNotice({conflict}:{conflict:Conflict}) {
  const {api,ready}=useAccount();
  const {resolve}=useTraining();
  const {doc}=conflict;
  const [attempt,retry]=useState(0);
  const [copy,setCopy]=useState<OpenWorkout|'loading'|'failed'|'deleted'>('loading');
  useEffect(()=>{
    let active=true;
    async function read(){
      if(!await ready()) throw Error();
      const row=await readFinished(api,doc.id);
      if(active) setCopy(row ?? 'deleted');
    }
    void read().catch(()=>{if(active)setCopy('failed');});
    const online=()=>retry(n=>n+1);
    window.addEventListener('online',online);
    return ()=>{active=false;window.removeEventListener('online',online);};
  },[api,ready,doc.id,attempt]);
  if(doc.kind!=='workout') return null;
  return <div className="card notice">
    <p role="alert">{doc.body.sessionName} · {dayOf(doc.body.date)}. {copy==='deleted'
      ? 'El otro teléfono borró el entreno. Tu corrección sigue aquí.'
      : 'Otro teléfono cambió el entreno. Elige qué versión conservar.'}</p>
    {copy==='loading' ? <p role="status">Leyendo la otra versión…</p> :
      copy==='failed' ? <button className="link" onClick={()=>retry(attempt+1)}>Reintentar</button> : <>
        {copy!=='deleted' && <button className="link" onClick={()=>resolve(doc,copy,true)}>{LABEL.useLocal}</button>}
        <button className="link" onClick={()=>resolve(doc,copy==='deleted'?undefined:copy,false)}>{LABEL.useRemote}</button>
      </>}
  </div>;
}
