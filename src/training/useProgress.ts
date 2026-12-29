import { useEffect, useState } from 'react';
import { useAccount, useGym } from '@/gym/GymProvider';
import { loadProgress, saveProgress, type ProgressCache } from '@/offline/dataCache';
import { useTraining } from './TrainingProvider';
import { isWorkout } from './documents';
import { chronological, completed } from './progress';
import type { ExerciseVisit } from '@/gym/types';

export function useProgress(id:string) {
  const {api,userId,ready} = useAccount();
  const {readAt} = useGym();
  const {local} = useTraining();
  const [cache,setCache] = useState(()=>loadProgress(userId));
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    let active = true;
    setCache(loadProgress(userId));
    async function refresh() {
      if (!await ready()) throw Error();
      const [visits,rows] = await Promise.all([api.consistency(),id ? api.exerciseHistory(id) : []]);
      if (!active) return;
      const patch:ProgressCache = id ? {visits,exercise:{id,rows}} : {visits};
      saveProgress(userId,patch);
      setCache(loadProgress(userId));
      setFailed(false);
    }
    void refresh().catch(()=>{if(active) setFailed(true);});
    return ()=>{active=false;};
  },[api,userId,ready,readAt,id]);

  const visits = new Map(cache.visits?.map(v=>[v.id,v]));
  const copy = cache.exercise?.id===id ? cache.exercise.rows : undefined;
  const rows:ExerciseVisit[] = [...(copy ?? [])];
  for (const {body:w} of local.filter(isWorkout)) {
    visits.delete(w.id);
    for (let i=rows.length-1;i>=0;i--) if(rows[i]!.id===w.id) rows.splice(i,1);
    if (!completed(w)) continue;
    visits.set(w.id,w);
    const slots = w.exercises.filter(e=>e.exerciseId===id && e.done.length);
    for (const measure of new Set(slots.map(e=>e.measure))) {
      rows.push({id:w.id,date:w.date,startedAt:w.startedAt,measure,
        done:slots.filter(e=>e.measure===measure).flatMap(e=>e.done)});
    }
  }
  return {visits:[...visits.values()],rows:rows.sort(chronological),failed,copied:!!cache.visits && (!id || !!copy)};
}
