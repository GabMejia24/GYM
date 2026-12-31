import type { GymApi } from '@/gym/api';
import type { OpenWorkout } from '@/gym/types';
import { loadProgress, saveProgress } from '@/offline/dataCache';
import { chronological, completed, countSets } from './progress';

/** A missing row is meaningful only after the last page has arrived. */
export async function readFinished(api:GymApi,id:string) {
  let cursor;
  for (;;) {
    const page=await api.history(cursor,50);
    const found=page.find(r=>r.workout.id===id);
    if(found || page.length<50) return found;
    cursor=page.at(-1)!.workout;
  }
}

/** Keep a confirmed change visible even if the next refresh loses the connection. */
export function rememberWorkout(user:string,row:OpenWorkout) {
  const cache=loadProgress(user);
  const w=row.workout;
  const history=cache.history?.filter(r=>r.workout.id!==w.id) ?? [];
  const visits=cache.visits?.filter(v=>v.id!==w.id);
  const exercise=cache.exercise;
  const sets=cache.sets?.filter(r=>r.id!==w.id);
  if(exercise) exercise.rows=exercise.rows.filter(r=>r.id!==w.id);
  if(completed(w)){
    history.push(row);
    sets?.push(...countSets(w));
    visits?.push({id:w.id,date:w.date,startedAt:w.startedAt,weekPlan:w.weekPlan,sessionId:w.sessionId});
    if(exercise){
      const slots=w.exercises.filter(e=>e.exerciseId===exercise.id && e.done.length);
      for(const measure of new Set(slots.map(e=>e.measure))) {
        exercise.rows.push({id:w.id,date:w.date,startedAt:w.startedAt,measure,
          done:slots.filter(e=>e.measure===measure).flatMap(e=>e.done)});
      }
    }
  }
  saveProgress(user,{history:history.sort((a,b)=>chronological(b.workout,a.workout)),visits,exercise,sets});
}
