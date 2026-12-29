import { useGym } from '@/gym/GymProvider';
import { formatNumber, formatWeight } from '@/gym/labels';
import type { Unit } from '@/gym/types';
import { useTraining } from './TrainingProvider';
import { isWorkout } from './documents';
import { chronological, completed, estimate, records, setsOf, type Achievement } from './progress';
import { MEASURE_NAME } from './setText';
import type { Workout } from './types';
import { toUnit } from './weights';
import { isPast } from './workout';

function describe({kind,set}:Achievement,unit:Unit) {
  const weight=formatWeight(toUnit(set.weight ?? 0,set.unit,unit),unit);
  if(kind==='weight') return 'Peso máximo · '+weight;
  if(kind==='estimate') {
    const value=toUnit(estimate(set),set.unit,unit);
    return 'Máximo estimado · '+formatWeight(Math.round(value*2)/2,unit);
  }
  return formatNumber(set.reps)+' '+MEASURE_NAME[set.measure]+(set.weight?' con '+weight:' sin lastre');
}

export function FinishRecords({workout}:{workout:Workout}) {
  const {bests,settings,exercises}=useGym();
  const local=useTraining().local.filter(isWorkout);
  if(isPast(workout) || !bests || local.some(doc=>doc.correction)) return null;
  const previous=local.map(doc=>doc.body).filter(w=>completed(w) && w.id!==workout.id && chronological(w,workout)<0);
  const wins=records([...bests,...previous.flatMap(setsOf)],setsOf(workout));
  if(!wins.length) return null;
  return <section className="card stack">
    <h2>Récords</h2>
    {wins.map(win=><div key={win.set.exerciseId+win.kind}>
      <strong>{exercises.find(e=>e.id===win.set.exerciseId)?.name}</strong>
      <p>{describe(win,settings.unit)}</p>
    </div>)}
  </section>;
}
