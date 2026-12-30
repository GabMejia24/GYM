import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useGym } from '@/gym/GymProvider';
import { formatNumber } from '@/gym/labels';
import type { Exercise, OpenWorkout } from '@/gym/types';
import { ConfirmSheet } from '@/ui/ConfirmSheet';
import { Sheet } from '@/ui/Sheet';
import { useTraining } from './TrainingProvider';
import type { Workout, WorkoutExercise, DoneSet } from './types';
import { addSet, changeSet, removeSet } from './workout';
import { readWeight, readReps, stepReps, stepWeight, type Problem } from './entry';
import { increment, toUnit } from './weights';
import { lastText, MEASURE_NAME } from './setText';
import { SetEditor } from './SetEditor';
import { useNote, NoteField } from './NoteField';

type Save = (change:(w:Workout)=>Workout)=>boolean;

export function Correction({read}:{read:OpenWorkout}) {
  const w=read.workout;
  const {correct}=useTraining();
  const {exercises,settings:{unit}}=useGym();
  const navigate=useNavigate();
  const [asking,ask]=useState<OpenWorkout>();
  const [editing,edit]=useState(false);
  const [error,fail]=useState(false);
  const [slot,select]=useState<{save:Save;e:WorkoutExercise;exercise:Exercise;set?:DoneSet}>();
  const save:Save=change=>{
    const ok=correct(w.id,read,change);
    fail(!ok);
    return ok;
  };
  const note=useNote(w.note,text=>save(current=>({...current,note:text})));
  const empty=!w.note.trim() && w.exercises.every(e=>!e.checkedAt && !e.done.length && !e.note.trim());
  return <div className="card stack">
    {error && <p role="alert">No se guardó el cambio. Revisa los avisos de sincronización.</p>}
    {editing && <>
      <label className="stack">Sensación
        <select className="field" value={w.feeling ?? ''} onChange={event=>{
          const feeling=event.target.value as Workout['feeling'];
          save(current=>({...current,feeling:feeling || null}));
        }}>
          <option value="">Sin indicar</option><option value="low">Flojo</option>
          <option value="good">Bien</option><option value="strong">Fuerte</option>
        </select>
      </label>
      <NoteField label="Nota del entreno" note={note}/>
      {w.exercises.map(e=>{
        const exercise=exercises.find(x=>x.id===e.exerciseId);
        return exercise && <section key={e.id} className="stack">
          <h2>{exercise.name}</h2>
          {e.done.map((s,i)=><button className="button secondary" key={s.id} onClick={()=>select({e,exercise,set:s,save})}>
            Serie {formatNumber(i+1)} · {lastText([s],{...exercise,measure:e.measure},unit)}
          </button>)}
          {e.done.length<20 && <button className="link" onClick={()=>select({e,exercise,save})}>Añadir serie</button>}
        </section>;
      })}
    </>}
    <button className="button secondary" onClick={()=>{if(!editing || note.flush()) edit(!editing);}}>
      {editing?'Listo':'Corregir'}
    </button>
    {empty && <p>No quedan series, marcas ni notas. Puedes borrar el entreno.</p>}
    <button className="link" onClick={()=>ask(read)}>Borrar entreno</button>
    {asking && <ConfirmSheet title="¿Borrar entreno?" text="Dejará de aparecer en el historial y en tu progreso."
      action="Borrar" onClose={()=>ask(undefined)} onConfirm={()=>{
        if(correct(w.id,asking,current=>({...current,discarded:true}))) void navigate('/progreso/entrenos',{replace:true});
        else fail(true);
      }}/>}
    {slot && <EditSet {...slot} close={()=>select(undefined)}/>}
  </div>;
}

function EditSet({e,exercise,set,save,close}:{
  e:WorkoutExercise;exercise:Exercise;set?:DoneSet;save:Save;close:()=>void;
}) {
  const {settings:{unit}}=useGym();
  const initial=set ?? e.done.at(-1);
  const [weight,type]=useState<string>();
  const [reps,count]=useState(String(initial?.reps ?? e.repsMin));
  const [rir,reserve]=useState(String(set?.rir ?? ''));
  const [problem,show]=useState<Problem|null>(null);
  const shown=weight ?? (initial?.weight==null?'':String(toUnit(initial.weight,initial.unit,unit)));
  const [id]=useState(()=>crypto.randomUUID());
  function commit(){
    const mass=weight===undefined && initial ? {weight:initial.weight,unit:initial.unit} :
      {...readWeight(shown,exercise),unit};
    if('field' in mass) return show(mass);
    const amount=readReps(reps,e.measure);
    if('field' in amount) return show(amount);
    const fields={...mass,...amount,rir:rir===''?null:Number(rir)};
    // Saved as it was: there is nothing to send, and nothing went wrong.
    if(set && set.weight===fields.weight && set.unit===fields.unit && set.reps===fields.reps && set.rir===fields.rir) return close();
    const ok=save(w=>set ? changeSet(w,set.id,fields) :
      addSet(w,e.id,{id,...fields,doneAt:w.finishedAt!}));
    if(ok) close();
    else show({field:'reps',text:'No se guardó. Comprueba la serie y la conexión.'});
  }
  const name=MEASURE_NAME[e.measure];
  return <Sheet title={exercise.name} onClose={close}>
    <SetEditor ref={null} title={set?'Corregir serie':'Añadir serie'} goal={e.perSide?'Por lado':''}
      weight={{value:shown,name:'Peso',caption:unit,noun:'peso',inputRef:null,onType:type,
        onStep:d=>type(stepWeight(shown,d*increment(unit,exercise.isBasic)))}}
      reps={{value:reps,name,caption:name,noun:name,inputRef:null,onType:count,onStep:d=>count(stepReps(reps,d))}}
      problem={problem} onEnter={commit}>
      <label className="stack">RIR
        <select className="field" value={rir} onChange={event=>reserve(event.target.value)}>
          <option value="">Sin indicar</option>
          {[0,1,2,3,4].map(n=><option value={n} key={n}>{formatNumber(n)}</option>)}
        </select>
      </label>
      <button className="button" onClick={commit}>Guardar serie</button>
      {set && <button className="link" onClick={()=>{if(save(w=>removeSet(w,set.id))) close();}}>Quitar serie</button>}
    </SetEditor>
  </Sheet>;
}
