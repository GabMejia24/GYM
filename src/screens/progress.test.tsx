import { loadProgress } from '@/offline/dataCache';
import { rememberWorkout } from '@/training/corrections';
import { vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { createOutbox } from '@/offline/outbox';
import { setOnline } from '@/test/phone';
import type { Workout } from '@/training/types';
import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it } from 'vitest';
import { App } from '@/App';
import { createFakeRest, exerciseRow } from '@/test/fakeRest';
import { createFakeAuth, session } from '@/test/fakeAuth';
import { localDate } from '@/training/workout';

const date=localDate(new Date());
const at=date+'T09:00:00.000Z';
function visit(id:string) {
  return {id,device:'other',op:'old',session_id:'s',session_name:'Sesión '+id,date,started_at:at,
    finished_at:date+'T09:30:00.000Z',discarded:false,week_plan:['s'],feeling:'good',note:'Nota',
    exercises:[{id:'slot',exercise_id:'x',measure:'reps',sets:1,reps_min:5,reps_max:8,rest_seconds:90,
      per_side:true,skipped:true,note:'',checked_at:null,
      done:[{id:'set',weight:40,unit:'lb',reps:8,rir:1,done_at:at}]}]};
}
function setup(count=1,path='/progreso') {
  const rest=createFakeRest({ent_settings:[{unit:'lb',rest_seconds:90}],
    ent_sessions:[{id:'s',name:'Actual',optional:false,archived_at:null}],
    ent_exercises:[exerciseRow('x','Remo')],ent_workouts:Array.from({length:count},(_,i)=>visit(String(i)))});
  window.history.replaceState(null,'',path);
  render(<App config={{ok:true,url:'https://example.supabase.co',key:'test'}}
    client={{...createFakeAuth(session).client,...rest.client}}/>);
  return rest;
}
it('shows a single accessible point and counts the saved plan',async()=>{
  setup();
  const chart=await screen.findByRole('img',{name:/Peso máximo por entreno.*40 lb/});
  expect(chart.querySelector('polyline')).toBeNull();
  expect(screen.getByText('1 de 1')).toBeVisible();
  fireEvent.click(screen.getByText('Ver todo'));
  expect(screen.getByText('Todo el historial')).toBeVisible();
});
it('starts with an explanation when there are no visits',async()=>{
  setup(0);
  expect(await screen.findByText(/Aquí verás tu progreso/)).toBeVisible();
});
it('pages through ties and opens a historical name with skipped sets',async()=>{
  setup(53,'/progreso/entrenos');
  fireEvent.click(await screen.findByText('Ver más'));
  fireEvent.click(await screen.findByText('Ver más'));
  await screen.findByText('Sesión 0');
  expect(screen.getAllByText(/^Sesión /)).toHaveLength(53);
  const history = loadProgress('user-a').history!;
  expect(history).toHaveLength(40);
  expect(history.some(r=>r.workout.id==='0')).toBe(false);
  fireEvent.click(await screen.findByText('Sesión 0'));
  expect(await screen.findByText('Nota')).toBeVisible();
  expect(screen.getByText(/RIR 1/)).toBeVisible();
  expect(screen.getByText('Saltado')).toBeVisible();
  expect(screen.getByText(/30:00/)).toBeVisible();
});
it('edits a set and confirms soft deletion',async()=>{
  const rest=setup(1,'/progreso/entrenos/0');
  fireEvent.click(await screen.findByText('Corregir'));
  fireEvent.click(screen.getByText(/Serie 1 ·/));
  // Saved untouched: it closes, without telling of a failure.
  fireEvent.click(screen.getByText('Guardar serie'));
  await waitFor(()=>expect(screen.queryByText('Guardar serie')).toBeNull());
  expect(screen.queryByText(/No se guardó/)).toBeNull();
  fireEvent.click(screen.getByText(/Serie 1 ·/));
  fireEvent.change(screen.getByLabelText('Peso'),{target:{value:'44'}});
  fireEvent.change(screen.getByLabelText('RIR'),{target:{value:'3'}});
  fireEvent.click(screen.getByText('Guardar serie'));
  expect(await screen.findByText(/44 lb.*RIR 3/)).toBeVisible();
  fireEvent.click(screen.getByText('Borrar entreno'));
  expect(rest.tables.ent_workouts[0]?.discarded).toBe(false);
  fireEvent.click(screen.getByText('Borrar'));
  await screen.findByText('Aún no hay entrenos terminados.');
  await waitFor(()=>expect(rest.tables.ent_workouts).toMatchObject([{
    discarded:true,finished_at:date+'T09:30:00.000Z',exercises:[{done:[{weight:44,rir:3}]}],
  }]));
  expect(screen.queryByText('Usar lo de este teléfono')).toBeNull();
});

it('shows an offline completion exactly once before and after sync',async()=>{
  const rest=setup(0);
  await screen.findByText(/Aquí verás tu progreso/);
  try {
    await setOnline(rest,false);
    const row=visit('local');
    const workout:Workout={id:'local',sessionId:'s',date,sessionName:'Entreno local',startedAt:at,
      finishedAt:row.finished_at,weekPlan:['s'],feeling:null,note:'',discarded:false,
      exercises:[{id:'slot',exerciseId:'x',perSide:true,measure:'reps',sets:1,repsMin:5,repsMax:8,
        restSeconds:90,checkedAt:null,skipped:true,note:'',
        done:[{id:'set',weight:40,unit:'lb',reps:8,rir:null,doneAt:at}]}]};
    createOutbox('user-a',()=>{}).put({kind:'workout',id:workout.id,body:workout});
    fireEvent(window,new StorageEvent('storage',{key:'entreno:out:user-a:workout:local',newValue:'changed'}));
    expect(await screen.findByText('Entreno local')).toBeVisible();
    expect(screen.getByText('1 de 1')).toBeVisible();
    expect(screen.getByRole('img',{name:/40 lb/}).querySelectorAll('circle')).toHaveLength(1);
    await setOnline(rest,true);
    await waitFor(()=>expect(rest.tables.ent_workouts).toHaveLength(1));
    expect(screen.getAllByText('Entreno local')).toHaveLength(1);
  } finally {
    vi.restoreAllMocks();
  }
});

it('retains the newest forty when a confirmation arrives out of order', async () => {
  setup(40,'/progreso/entrenos');
  fireEvent.click(await screen.findByText('Ver más'));
  await waitFor(()=>expect(loadProgress('user-a').history).toHaveLength(40));
  const row=loadProgress('user-a').history![0]!;
  for(const id of ['latest','earliest']) {
    const startedAt=id==='latest'?'2035-01-01T12:00Z':'2000-01-01T12:00Z';
    rememberWorkout('user-a',{...row,workout:{...row.workout,id,startedAt}});
  }
  const saved=JSON.parse(localStorage.getItem('entreno:progress:user-a')!).history;
  expect(saved).toHaveLength(40);
  expect(saved[0].workout.id).toBe('latest');
  expect(saved.at(-1).workout.id).not.toBe('earliest');
});
