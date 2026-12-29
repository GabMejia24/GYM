import { it, expect } from 'vitest';
import { createDb, publicTables, run, USER_A, USER_B } from './helpers';
import { migrate } from './db';
import { seedDemo } from './seed';

it('upgrades populated accounts without changing rows or the previous snapshot', async () => {
  const file = 'ent_0004_progress.sql';
  const db = await createDb(file);
  try {
    await db.query('insert into auth.users values ($1), ($2)', [USER_A, USER_B]);
    await seedDemo(db, USER_A);
    await db.exec('begin');
    const snapshot = async () => {
      const rows = [];
      for (const table of await publicTables(db)) {
        rows.push((await db.query('select to_jsonb(t) from '+table+' t order by 1')).rows);
      }
      return rows;
    };
    async function read<T>(expr:string, args:unknown[]=[], user=USER_A) {
      return (await run<{data:T}>(db,{user},'select '+expr+' as data',args)).rows[0]!.data;
    }
    const before = await snapshot();
    const old = await read('ent_load()');
    await migrate(db,file);
    expect(await snapshot()).toEqual(before);
    const {bests,...rest} = await read<{bests:{exercise_id:string}[]}>('ent_load()');
    expect(rest).toEqual(old);
    expect(bests).toHaveLength(27);
    const exercise = bests[0]!.exercise_id;
    expect(await read('ent_exercise_history($1)',[exercise])).toHaveLength(9);
    expect(await read('ent_consistency()')).toHaveLength(9);
    for (const expr of ['ent_history(null,null,20)','ent_consistency()','ent_cardio_history(null,null,20)',
      'ent_steps_history(null,20)',"ent_load()->'bests'",'ent_exercise_history($1)']) {
      expect(await read(expr,expr.includes('$1')?[exercise]:[],USER_B)).toEqual([]);
    }
    await db.query(`insert into ent_workouts(id,user_id,device,op,session_name,date,started_at,finished_at,discarded)
      select gen_random_uuid(),$1,gen_random_uuid(),gen_random_uuid(),'A',current_date,
      '2035-01-01 12:00:00.000123Z',now(),false from generate_series(1,55)`,[USER_A]);
    type Row = {id:string;started_at:string};
    const first = await read<Row[]>('ent_history(null,null,99)');
    expect(first).toHaveLength(50);
    const last = first.at(-1)!;
    expect(last.started_at).toContain('.000123');
    const next = await read<Row[]>('ent_history($1,$2,50)',[last.started_at,last.id]);
    expect(new Set([...first,...next].map(w=>w.id)).size).toBe(64);
    expect(next).toHaveLength(14);
    expect(next.at(-1)).toMatchObject({op:expect.any(String),device:expect.any(String),
      exercises:expect.arrayContaining([expect.objectContaining({done:expect.any(Array)})])});
    await db.exec('rollback');
  } finally {
    await db.close();
  }
},60000);
