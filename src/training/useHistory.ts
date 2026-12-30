import { useEffect, useState } from 'react';
import { useAccount, useGym } from '@/gym/GymProvider';
import { loadProgress, saveProgress } from '@/offline/dataCache';
import { useTraining } from './TrainingProvider';
import { isWorkout } from './documents';
import { chronological, completed } from './progress';
import type { OpenWorkout } from '@/gym/types';

const size=20;
export function useHistory(target?:string) {
  const {api,userId,ready}=useAccount();
  const {readAt}=useGym();
  const {local,pages}=useTraining();
  // Read through the cache on the same render that retires a confirmed document.
  // Waiting for an effect would expose the previous op to the next tap.
  const history=loadProgress(userId).history;
  const [limit,setLimit]=useState(()=>Math.max(size,history?.length ?? 0,pages.current.length));
  const [state,setState]=useState<'loading'|'failed'|'ready'>('loading');
  const [more,setMore]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    let active=true;
    async function read(){
      setState('loading');
      if (!await ready()) throw Error();
      const rows:OpenWorkout[]=[];
      const seen=new Set<string>();
      while(active) {
        const page=await api.history(rows.at(-1)?.workout,size);
        if(!active) return;
        for (const row of page) {
          if (!seen.has(row.workout.id)) rows.push(row);
          seen.add(row.workout.id);
        }
        if(page.length<size || (rows.length>=limit && (!target || rows.some(r=>r.workout.id===target)))) {
          // The phone stores only the latest; the rest stays in memory.
          pages.current=rows;
          saveProgress(userId,{history:rows});
          setMore(page.length===size);
          setState('ready');
          return;
        }
      }
    }
    void read().catch(()=>{if(active) setState('failed');});
    return ()=>{active=false;};
  },[readAt,api,userId,ready,limit,target,attempt,pages]);

  const merged=new Map([...pages.current,...history ?? []].map(r=>[r.workout.id,r]));
  for(const doc of local.filter(isWorkout)){
    if(completed(doc.body)) merged.set(doc.id,{workout:doc.body,op:doc.op,device:''});
    else merged.delete(doc.id);
  }
  return {rows:[...merged.values()].sort((a,b)=>chronological(b.workout,a.workout)),
    copied:!!history,state,more,loadMore:()=>setLimit(limit+size),retry:()=>retry(n=>n+1)};
}
