import { useEffect, useState } from 'react';
import { useAccount, useGym } from '@/gym/GymProvider';
import { loadProgress, saveProgress, type ProgressCache } from '@/offline/dataCache';
import { useTraining } from './TrainingProvider';
import { isWorkout } from './documents';
import { chronological, completed, countSets, monday, offset } from './progress';
import { localDate } from './workout';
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
      const from = offset(monday(localDate(new Date())),-7);
      const [visits,rows,sets] = await Promise.all([api.consistency(),id ? api.exerciseHistory(id) : [],api.setsSince(from)]);
      if (!active) return;
      const patch:ProgressCache = id ? {visits,sets,exercise:{id,rows}} : {visits,sets};
      saveProgress(userId,patch);
      setCache(loadProgress(userId));
      setFailed(false);
    }
    void refresh().catch(()=>{if(active) setFailed(true);});
    return ()=>{active=false;};
  },[api,userId,ready,readAt,id]);

  const fallback = cache.history?.map(r=>r.workout) ?? [];
  const visits = new Map((cache.visits ?? fallback).map(v=>[v.id,v]));
  const copy = cache.exercise?.id===id ? cache.exercise.rows : undefined;
  const rows:ExerciseVisit[] = [...(copy ?? [])];
  const pending = local.filter(isWorkout).map(doc=>doc.body);
  const here = new Set(pending.map(w=>w.id));
  const sets = [...(cache.sets ?? fallback.flatMap(countSets)).filter(r=>!here.has(r.id)),
    ...pending.filter(completed).flatMap(countSets)];
  // When an exercise has no chart cached, saved history can still supply its visible points.
  for (const w of [...(copy ? [] : fallback),...pending]) {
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
  return {sets,visits:[...visits.values()],rows:rows.sort(chronological),failed,copied:!!cache.visits && (!id || !!copy)};
}
