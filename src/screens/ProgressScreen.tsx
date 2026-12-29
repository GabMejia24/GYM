import { WorkoutList } from './HistoryScreen';
import { useMemo, useState } from 'react';
import { useToday } from '@/gym/useToday';
import { useGym } from '@/gym/GymProvider';
import { formatNumber, formatWeight } from '@/gym/labels';
import type { ExerciseVisit, Unit } from '@/gym/types';
import { useTraining } from '@/training/TrainingProvider';
import { useProgress } from '@/training/useProgress';
import { isWorkout } from '@/training/documents';
import { compareWeight, completed, consistency, estimate, milestones, offset, setsOf, type Best } from '@/training/progress';
import { localDate } from '@/training/workout';
import { toUnit } from '@/training/weights';
import { Screen } from './Screen';
import '@/styles/progress.css';

const short = (day:string)=>new Date(day+'T12:00').toLocaleDateString('es',{day:'numeric',month:'short'});
const display = (s:Best,unit:Unit)=>toUnit(s.weight ?? 0,s.unit,unit);
const heaviest = (a:Best,b:Best)=>compareWeight(b,a)>0 ? b : a;
const quantity = {reps:'repeticiones',seconds:'segundos',meters:'metros'};

export function ProgressScreen() {
  const {exercises,bests,lastTimes,settings,reload} = useGym();
  const {local} = useTraining();
  const ids = new Set([...(bests ?? lastTimes),...local.filter(isWorkout).map(d=>d.body)
    .filter(completed).flatMap(setsOf)].map(s=>s.exerciseId));
  const options = exercises.filter(e=>ids.has(e.id));
  const [selected,select] = useState('');
  const id = options.find(e=>e.id===selected)?.id ?? options[0]?.id ?? '';
  const {visits,rows,failed,copied} = useProgress(id);
  const today = localDate(useToday());
  const {weeks,streak} = consistency(visits,today);
  return <Screen title="Progreso">
    {failed && <div className="card notice"><p role="status">{copied
      ? 'Sin conexión. Ves la última copia y lo anotado aquí.'
      : 'Sin conexión y sin copia completa. Solo verás los datos disponibles en este teléfono.'}</p>
      <button className="link" onClick={()=>void reload()}>Reintentar</button></div>}
    <section className="card stack">
      <h2>Constancia</h2>
      <p><strong className="progress-number">{formatNumber(streak)}</strong> {streak===1?'semana completa':'semanas seguidas completas'}</p>
      {weeks.map(({date,boxes},i)=>{
        const count = boxes.filter(Boolean).length;
        return <div key={date} className="progress-week">
          <span>{i ? short(date) : 'Esta semana'}</span>
          <div aria-hidden="true">{boxes.map((done,j)=><i key={j}>{done?'✓':''}</i>)}</div>
          <small>{boxes.length ? formatNumber(count)+' de '+formatNumber(boxes.length) : 'Sin plan'}</small>
        </div>;
      })}
    </section>
    <section className="card stack">
      <h2>Ejercicio</h2>
      {!id ? <p className="muted">{visits.length ? 'Anota series para ver la gráfica.' :
        'Aquí verás tu progreso cuando termines tu primer entreno.'}</p> : <>
        <select aria-label="Ejercicio" className="field" value={id} onChange={e=>select(e.target.value)}>
          {options.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        {rows.length ? <Chart key={id} rows={rows} unit={settings.unit} today={today}/> :
          <p role="status">{failed || copied ? 'Sin series disponibles.' : 'Cargando…'}</p>}
      </>}
    </section>
    <WorkoutList recent/>
  </Screen>;
}

function Chart({rows,unit,today}:{rows:ExerciseVisit[];unit:Unit;today:string}) {
  const [all,setAll] = useState(false);
  const [chosen,choose] = useState(rows.at(-1)!.measure);
  const measures = [...new Set(rows.map(r=>r.measure))];
  const measure = measures.includes(chosen) ? chosen : measures[0]!;
  const achievements = useMemo(()=>milestones(rows.filter(r=>r.measure===measure)),[rows,measure]);
  const series = rows.filter(r=>r.measure===measure).map(r=>({
    date:r.date, sets:r.done.map(s=>({...s,exerciseId:'',measure}))
  }));
  const sets = series.flatMap(r=>r.sets);
  const max = sets.reduce(heaviest);
  const reps = Math.max(...sets.filter(s=>compareWeight(s,max)===0).map(s=>s.reps));
  const best = sets.reduce((a,b)=>estimate(b)*(b.unit==='lb'?0.45359237:1)>estimate(a)*(a.unit==='lb'?0.45359237:1)?b:a);
  const start = offset(today,-83);
  const points = series.filter(r=>all || r.date>=start).map(r=>({date:r.date,set:r.sets.reduce(heaviest)}));
  const values = points.map(p=>display(p.set,unit));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const last = values.at(-1);
  const delta = last===undefined || compareWeight(points.at(-1)!.set,points[0]!.set)===0 ? 0 : last-values[0]!;
  const positions = values.map((v,i)=>[values.length===1?150:6+288*i/(values.length-1),high===low?55:100-90*(v-low)/(high-low)]);
  return <>
    {measures.length>1 && <select className="field" aria-label="Medida" value={measure}
      onChange={e=>choose(e.target.value as typeof measure)}>
      {measures.map(m=><option key={m} value={m}>{quantity[m]}</option>)}</select>}
    <div className="progress-line"><span>{all?'Todo el historial':'Últimas 12 semanas'}</span>
      <button className="link" onClick={()=>setAll(!all)}>{all?'Ver 12 semanas':'Ver todo'}</button></div>
    {last===undefined ? <p>Sin series en este periodo.</p> : <>
      <div className="progress-line"><strong className="progress-number">{formatWeight(last,unit)}</strong>
        {points.length>1 && <span>{delta>0?'+':''}{formatWeight(delta,unit)} desde el inicio</span>}</div>
      <svg viewBox="0 0 300 110" role="img" aria-label={'Peso máximo por entreno. '+points.map((p,i)=>
        p.date+', '+formatWeight(values[i]!,unit)).join('. ')}>
        {[10,55,100].map(y=><path key={y} d={'M0 '+y+'h300'} stroke="var(--line)"/>)}
        {points.length>1 && <polyline fill="none" stroke="currentColor" strokeWidth="2" points={positions.join(' ')}/>}
        {positions.map(([cx,cy],i)=><circle key={i} cx={cx} cy={cy} r="4" fill="var(--seal)" stroke="var(--ink)"/>)}
      </svg>
      <div className="progress-line muted"><span>{short(points[0]!.date)}</span>
        {points.length>1 && <span>{short(points.at(-1)!.date)}</span>}</div>
    </>}
    <h2>Récords</h2>
    {!achievements.length && <p className="muted">Estas son tus marcas de partida. Aún no las has superado.</p>}
    <div className="progress-line">Peso máximo <b>{max.weight?formatWeight(display(max,unit),unit):'Sin lastre'}</b></div>
    <div className="progress-line">Más {quantity[measure]} {max.weight?'con ese peso':'sin lastre'} <b>{formatNumber(reps)}</b></div>
    {measure==='reps' && !!best.weight && <div className="progress-line">Máximo estimado
      <b>{formatWeight(Math.round(toUnit(estimate(best),best.unit,unit)*2)/2,unit)}</b></div>}
    {!!achievements.length && <details className="milestones">
      <summary>Cuándo superaste tus marcas</summary>
      {achievements.slice().reverse().map(({id,date,wins})=><div className="stack" key={id}>
        <strong>{new Date(date+'T12:00').toLocaleDateString('es',{dateStyle:'long'})}</strong>
        {wins.map(({kind,set})=><p key={kind}>{kind==='weight' ? 'Peso máximo · '+formatWeight(display(set,unit),unit)
          : kind==='reps' ? formatNumber(set.reps)+' '+quantity[measure]+(set.weight?' con '+formatWeight(display(set,unit),unit):' sin lastre')
          : 'Máximo estimado · '+formatWeight(Math.round(toUnit(estimate(set),set.unit,unit)*2)/2,unit)}</p>)}
      </div>)}
    </details>}
  </>;
}
