import { Fragment, useState, useEffect } from 'react';
import { Link } from 'react-router';
import { useAccount, useGym } from '@/gym/GymProvider';
import { formatNumber } from '@/gym/labels';
import type { GymData } from '@/gym/types';
import { loadProgress, saveProgress } from '@/offline/dataCache';
import { activityName, lengthText } from '@/training/activities';
import { useTraining } from '@/training/TrainingProvider';
import { MinutesSheet } from '@/training/sheets/MinutesSheet';
import { StepsSheet } from '@/training/sheets/StepsSheet';
import { monthName, fullDay } from './HistoryScreen';
import { Screen } from './Screen';

type Entry=GymData['cardio'][number];
type Day=GymData['steps'][number];
const size=20;

export function ActivityScreen(){
  const {api,ready,userId}=useAccount();
  const {readAt,cardio,steps,reload}=useGym();
  const {local}=useTraining();
  const [cache,setCache]=useState(()=>loadProgress(userId));
  const [limit,setLimit]=useState(()=>Math.max(size,cache.steps?.length ?? 0,cache.cardio?.length ?? 0));
  const [more,setMore]=useState(false);
  const [state,setState]=useState<'loading'|'failed'|'ready'>('loading');
  const [entry,edit]=useState<Entry>();
  const [day,pick]=useState<Day>();
  const [said,say]=useState('');
  useEffect(()=>{
    let active=true;
    async function refresh(){
      setCache(loadProgress(userId));
      setState('loading');
      if(!await ready()) throw Error();
      const cardio:Entry[]=[],steps:Day[]=[];
      let hasCardio=true,hasSteps=true;
      while(active && (hasCardio || hasSteps) && Math.max(cardio.length,steps.length)<limit){
        const [a,b]:[Entry[],Day[]]=await Promise.all([hasCardio?api.cardioHistory(cardio.at(-1)?.entry):[],
          hasSteps?api.stepsHistory(steps.at(-1)?.date):[]]);
        cardio.push(...a);
        steps.push(...b);
        hasCardio=a.length===size;
        hasSteps=b.length===size;
      }
      if(!active) return;
      saveProgress(userId,{cardio,steps});
      setCache({cardio,steps});
      setMore(hasCardio || hasSteps);
      setState('ready');
    }
    void refresh().catch(()=>{if(active)setState('failed');});
    return ()=>{active=false;};
  },[api,ready,userId,readAt,limit]);

  const entries=new Map((cache.cardio ?? cardio).map(c=>[c.entry.id,c]));
  const days=new Map((cache.steps ?? steps).map(s=>[s.date,s]));
  for(const doc of local){
    if(doc.kind==='steps') days.set(doc.id,{...doc.body,version:doc.version});
    if(doc.kind==='cardio'){
      if(doc.body.deleted) entries.delete(doc.id);
      else entries.set(doc.id,{entry:doc.body,op:doc.op});
    }
  }
  const rows=[
    ...[...entries.values()].sort((a,b)=>Date.parse(b.entry.startedAt)-Date.parse(a.entry.startedAt)).map(c=>({id:c.entry.id,date:c.entry.date,
      label:activityName(c.entry.activity)+' · '+lengthText(c.entry),open:()=>edit(c)})),
    ...[...days.values()].map(d=>({id:d.date,date:d.date,label:formatNumber(d.steps)+' pasos',open:()=>pick(d)}))
  ].sort((a,b)=>b.date.localeCompare(a.date));
  return <Screen title="Cardio y pasos" aside={<Link className="history-link" to="/cardio">Cardio</Link>}>
    <section className="card stack">
      {said && <p role="status">{said}</p>}
      {state==='failed' && <div><p>{cache.cardio?'Sin conexión. Ves la última copia.':'Sin conexión y sin copia del historial completo.'}</p>
        <button className="link" onClick={()=>void reload()}>Reintentar</button></div>}
      {state==='loading' && <p role="status">Cargando…</p>}
      {state==='ready' && !rows.length && <p>Aquí verás tu cardio y tus pasos.</p>}
      {rows.map((row,i)=><Fragment key={row.id}>
        {rows[i-1]?.date.slice(0,7)!==row.date.slice(0,7) && <h2>{monthName(row.date)}</h2>}
        <button className="history-row" onClick={row.open}><b>{row.label}</b>
          <small className="muted">{fullDay(row.date)}</small></button>
      </Fragment>)}
      {more && state==='ready' && <button className="button secondary" onClick={()=>setLimit(limit+size)}>Ver más</button>}
    </section>
    {entry && <MinutesSheet entry={entry.entry} historyOp={entry.op} onDone={say} onClose={()=>edit(undefined)}/>}
    {day && <StepsSheet day={day} onClose={()=>pick(undefined)}/>}
  </Screen>;
}
