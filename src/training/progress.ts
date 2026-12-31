import type { Workout, DoneSet } from './types';
import type { Exercise, ExerciseSets, Measure, Muscle } from '@/gym/types';
import { isPast, localDate } from './workout';

export type Best = Pick<DoneSet,'weight'|'unit'|'reps'> & {exerciseId: string; measure: Measure};
export type Achievement = {kind:'weight'|'reps'|'estimate'; set: Best};
export type Visit = Pick<Workout,'id'|'date'|'startedAt'|'sessionId'|'weekPlan'>;

const kg = (s:Best) => (s.weight ?? 0) * (s.unit === 'kg' ? 1 : 0.45359237);
const factor = (s:Best) => s.reps === 1 ? 1 : 1 + s.reps / 30;
export const estimate = (s:Best) => (s.weight ?? 0) * factor(s);

export function compareWeight(a:Best,b:Best) {
  if (a.unit === b.unit) return Math.sign((a.weight ?? 0) - (b.weight ?? 0));
  const difference = kg(a)-kg(b);
  return Math.abs(difference) <= 0.25 ? 0 : Math.sign(difference);
}

export function setsOf(w:Workout): Best[] {
  return w.exercises.flatMap(e=>e.done.map(({weight,unit,reps})=>({
    exerciseId:e.exerciseId,measure:e.measure,weight,unit,reps
  })));
}

export function records(before:Best[], current:Best[]): Achievement[] {
  const result: Achievement[] = [];
  for (const id of new Set(current.map(s=>s.exerciseId))) {
    let weight: Best | undefined;
    let reps: Best | undefined;
    let best: Best | undefined;
    for (const s of current.filter(s=>s.exerciseId===id)) {
      const prior = before.filter(p=>p.exerciseId===id && p.measure===s.measure);
      if (!prior.length) continue;
      const same = prior.filter(p=>compareWeight(s,p)===0);
      if (same.length && same.every(p=>s.reps>p.reps) && (!reps || s.reps>reps.reps)) reps=s;
      if (!s.weight) continue;
      if (prior.every(p=>compareWeight(s,p)>0) && (!weight || kg(s)>kg(weight))) weight=s;
      if (s.measure==='reps' && prior.every(p=>s.unit===p.unit ? estimate(s)>estimate(p)
        : kg(s)*factor(s)-kg(p)*factor(p)>0.25*(1+s.reps/30))
        && (!best || kg(s)*factor(s)>kg(best)*factor(best))) best=s;
    }
    if (weight) result.push({kind:'weight',set:weight});
    if (reps) result.push({kind:'reps',set:reps});
    if (best) result.push({kind:'estimate',set:best});
  }
  return result;
}

export function chronological(a:Pick<Visit,'startedAt'|'id'>, b:Pick<Visit,'startedAt'|'id'>) {
  const micros = (at:string) => Number((at.match(/\.(\d+)/)?.[1] ?? '').padEnd(6,'0').slice(3,6));
  return Date.parse(a.startedAt)-Date.parse(b.startedAt) || micros(a.startedAt)-micros(b.startedAt)
    || a.id.localeCompare(b.id);
}

export function completed(w:Workout) {
  return !!w.finishedAt && !w.discarded;
}

export function summary(w:Workout) {
  const duration = Date.parse(w.finishedAt ?? '')-Date.parse(w.startedAt);
  return { sets:setsOf(w).length, seconds: !isPast(w) && duration>0 ? Math.floor(duration/1000) : null };
}

export function offset(date:string, days:number) {
  const d = new Date(date+'T12:00');
  d.setDate(d.getDate()+days);
  return localDate(d);
}

export function monday(date:string) {
  return offset(date,-((new Date(date+'T12:00').getDay()+6)%7));
}

export function consistency(visits:Visit[],today:string) {
  const grouped = new Map<string,Visit[]>();
  for (const visit of [...visits].sort(chronological)) {
    const key = monday(visit.date);
    const week = grouped.get(key) ?? [];
    week.push(visit);
    grouped.set(key,week);
  }
  const start = monday(today);
  const weeks = Array.from({length:104},(_,i)=>{
    const date = offset(start,-7*i);
    const week = grouped.get(date) ?? [];
    const plan = (week.findLast(v=>!isPast(v)) ?? week.at(-1))?.weekPlan ?? [];
    const sessions = week.map(v=>v.sessionId);
    const boxes = plan.map(id=>{
      const index = sessions.indexOf(id);
      if (index<0) return false;
      sessions.splice(index,1);
      return true;
    });
    return {date,boxes,neutral:!!week.length && !plan.length,complete:!!boxes.length && boxes.every(Boolean)};
  });
  let streak = 0;
  for (const week of weeks) {
    if (week.complete) streak++;
    else if (week!==weeks[0] && !week.neutral) break;
  }
  return {weeks:weeks.slice(0,8),streak};
}

/** A backfilled or corrected visit can change every record after it. */
export function milestones(rows:import('@/gym/types').ExerciseVisit[]) {
  const previous = new Map<string,Best>();
  return [...rows].sort(chronological).flatMap(({id,date,measure,done})=>{
    const current = done.map(s=>({...s,exerciseId:'',measure}));
    const wins = records([...previous.values()],current);
    for(const set of current) {
      const key = [measure,set.unit,set.weight ?? 0].join('/');
      if ((previous.get(key)?.reps ?? 0) < set.reps) previous.set(key,set);
    }
    return wins.length ? [{id,date,wins}] : [];
  });
}

/** The sets done of each exercise. */
export function countSets(w:Workout):ExerciseSets[] {
  const found = new Map<string,number>();
  for (const e of w.exercises) if (e.done.length) found.set(e.exerciseId,(found.get(e.exerciseId) ?? 0)+e.done.length);
  return [...found].map(([exerciseId,sets])=>({id:w.id,date:w.date,exerciseId,sets}));
}

/** By the muscle each exercise has now: the sets of the week of `today` and of the one before. */
export function setsByMuscle(rows:ExerciseSets[],exercises:Exercise[],today:string) {
  const muscles = new Map(exercises.map(e=>[e.id,e.muscle]));
  const start = monday(today);
  const before = offset(start,-7);
  const next = offset(start,7);
  const found = new Map<Muscle,{now:number;before:number}>();
  for (const {date,exerciseId,sets} of rows) {
    if (date<before || date>=next) continue;
    const muscle = muscles.get(exerciseId) ?? 'other';
    const counts = found.get(muscle) ?? {now:0,before:0};
    counts[date>=start ? 'now' : 'before'] += sets;
    found.set(muscle,counts);
  }
  return [...found].map(([muscle,counts])=>({muscle,...counts})).sort((a,b)=>b.now-a.now || b.before-a.before);
}
