import { Correction } from '@/training/Correction';
import { Fragment } from 'react';
import { Link, useParams } from 'react-router';
import { useGym } from '@/gym/GymProvider';
import { formatNumber } from '@/gym/labels';
import { clockText } from '@/training/clockText';
import { summary } from '@/training/progress';
import { lastText } from '@/training/setText';
import { useHistory } from '@/training/useHistory';
import type { Workout } from '@/training/types';
import { Screen } from './Screen';
import '@/styles/progress.css';

const path='/progreso/entrenos';
export const monthName=(date:string)=>new Date(date+'T12:00').toLocaleDateString('es',{month:'long',year:'numeric'});
export const fullDay=(date:string)=>new Date(date+'T12:00').toLocaleDateString('es',{day:'numeric',month:'short',year:'numeric'});

function description(w:Workout) {
  const {sets,seconds}=summary(w);
  return fullDay(w.date)+' · '+formatNumber(sets)+(sets===1?' serie':' series')+(seconds===null?'':' · '+clockText(seconds))+(w.deload?' · Descarga':'');
}

function Status({history:h}:{history:ReturnType<typeof useHistory>}) {
  if(h.state==='failed') return <div role="status">
    <p>{h.copied?'Sin conexión. Ves la última copia y los cambios de este teléfono.':'Sin conexión y sin copia del historial.'}</p>
    <button className="link" onClick={h.retry}>Reintentar</button>
  </div>;
  if(h.state==='loading') return <p role="status">Cargando entrenos…</p>;
  return null;
}

export function WorkoutList({recent=false}:{recent?:boolean}) {
  const history=useHistory();
  const rows=recent?history.rows.slice(0,5):history.rows;
  return <section className="card stack">
    {recent && <div className="progress-line"><h2>Entrenos</h2><Link className="history-link" to={path}>Ver todos</Link></div>}
    <Status history={history}/>
    {!rows.length && history.state==='ready' && <p className="muted">Aún no hay entrenos terminados.</p>}
    {rows.map(({workout:w},i)=><Fragment key={w.id}>
      {!recent && rows[i-1]?.workout.date.slice(0,7)!==w.date.slice(0,7) && <h2>{monthName(w.date)}</h2>}
      <Link className="history-row" to={path+'/'+w.id}><b>{w.sessionName}</b>
        <small className="muted">{description(w)}</small></Link>
    </Fragment>)}
    {!recent && history.more && history.state==='ready' &&
      <button className="button secondary" onClick={history.loadMore}>Ver más</button>}
  </section>;
}

export function HistoryScreen(){
  return <Screen title="Entrenos" aside={<Link className="history-link" to="/progreso">Progreso</Link>}><WorkoutList/></Screen>;
}

export function WorkoutScreen(){
  const {id}=useParams();
  const history=useHistory(id);
  const read=history.rows.find(r=>r.workout.id===id);
  const w=read?.workout;
  const {exercises,settings}=useGym();
  return <Screen title={w?.sessionName ?? 'Entreno'} aside={<Link className="history-link" to={path}>Entrenos</Link>}>
    <Status history={history}/>
    {!w && history.state==='ready' && <p>Este entreno ya no está disponible.</p>}
    {w && <>
      <div className="card stack">
        <p>{description(w)}</p>
        {w.feeling && <p>Sensación · {({low:'Flojo',good:'Bien',strong:'Fuerte'})[w.feeling]}</p>}
        {w.note && <p>{w.note}</p>}
      </div>
      <Correction key={w.id} read={read!}/>
      {w.exercises.map(e=>{
        const exercise=exercises.find(x=>x.id===e.exerciseId);
        return <section className="card stack" key={e.id}>
          <h2>{exercise?.name ?? 'Ejercicio'}{e.perSide?' · por lado':''}</h2>
          {e.skipped && <p>Saltado</p>}
          {!e.done.length && <p>{e.checkedAt?'Hecho':'Sin series'}</p>}
          {exercise && e.done.map((s,i)=><p key={s.id}>
            {formatNumber(i+1)} · {lastText([s],{...exercise,measure:e.measure},settings.unit)}
            {s.rir!==null && ' · RIR '+formatNumber(s.rir)}</p>)}
          {e.note && <p>{e.note}</p>}
        </section>;
      })}
    </>}
  </Screen>;
}
