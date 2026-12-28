import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { run, useDb, USER_A, USER_B } from './helpers';

const context = useDb(async (db) => {
  await db.query('insert into auth.users (id) values ($1), ($2)', [USER_A, USER_B]);
});
const a = { user: USER_A };
const b = { user: USER_B };

/** Muscle, equipment and names; "*" marks a basic one. */
const LIBRARY: [muscle: string, equipment: string, names: string[]][] = [
  ['chest', 'barbell', ['Press de banca*', 'Press inclinado con barra*']],
  ['chest', 'dumbbell', ['Press de banca con mancuernas*', 'Press inclinado con mancuernas*']],
  ['chest', 'machine', ['Press de pecho en máquina', 'Aperturas en polea', 'Aperturas en máquina']],
  ['chest', 'bodyweight', ['Flexiones', 'Fondos en paralelas*']],
  ['back', 'barbell', ['Remo con barra*', 'Peso muerto*']],
  ['back', 'dumbbell', ['Remo con mancuerna']],
  ['back', 'machine', ['Jalón al pecho*', 'Remo en polea*', 'Remo en máquina', 'Pull-over en polea']],
  ['back', 'bodyweight', ['Dominadas*']],
  ['shoulders', 'barbell', ['Press militar*']],
  ['shoulders', 'dumbbell', ['Press de hombro con mancuernas*', 'Elevaciones laterales', 'Pájaros']],
  ['shoulders', 'machine', ['Press de hombro en máquina', 'Elevación lateral en polea', 'Face pull']],
  ['biceps', 'barbell', ['Curl con barra']],
  ['biceps', 'dumbbell', ['Curl con mancuernas', 'Curl martillo', 'Curl inclinado']],
  ['biceps', 'machine', ['Curl en polea']],
  ['triceps', 'barbell', ['Press cerrado*']],
  ['triceps', 'dumbbell', ['Extensión de tríceps sobre la cabeza']],
  ['triceps', 'machine', ['Extensión de tríceps en polea']],
  ['quads', 'barbell', ['Sentadilla*']],
  ['quads', 'dumbbell', ['Zancadas', 'Sentadilla búlgara*']],
  ['quads', 'machine', ['Prensa*', 'Extensión de cuádriceps', 'Sentadilla hack*']],
  ['hamstrings', 'barbell', ['Peso muerto rumano*']],
  ['hamstrings', 'machine', ['Curl femoral acostado', 'Curl femoral sentado']],
  ['glutes', 'barbell', ['Hip thrust*']],
  ['glutes', 'machine', ['Patada de glúteo en polea', 'Abducción de cadera']],
  ['calves', 'machine', ['Elevación de talones de pie', 'Elevación de talones sentado']],
  ['abs', 'machine', ['Crunch en polea']],
  ['abs', 'bodyweight', ['Plancha', 'Elevación de piernas']],
];
const PER_SIDE = ['Zancadas', 'Sentadilla búlgara', 'Remo con mancuerna', 'Patada de glúteo en polea'];

const start = (db: PGlite, actor = a) => run(db, actor, 'select public.ent_start()');

async function exercises<R = Record<string, unknown>>(db: PGlite, columns: string, user = USER_A): Promise<R[]> {
  return (await db.query<R>(`select ${columns} from public.ent_exercises where user_id = $1 order by name`, [user]))
    .rows;
}

describe('the starting exercises', () => {
  it('starts with 49 exercises, in pounds and with 90 seconds of rest', async () => {
    const { db } = context();
    await start(db);
    expect(await exercises(db, 'id')).toHaveLength(49);
    expect((await db.query('select user_id, unit, rest_seconds from public.ent_settings')).rows).toEqual([
      { user_id: USER_A, unit: 'lb', rest_seconds: 90 },
    ]);
  });

  it('is exactly the list of the design', async () => {
    const { db } = context();
    await start(db);
    const expected = LIBRARY.flatMap(([muscle, equipment, names]) =>
      names.map((marked) => {
        const name = marked.replace('*', '');
        return {
          name,
          muscle,
          equipment,
          is_basic: marked.endsWith('*'),
          per_side: PER_SIDE.includes(name),
          custom: false,
          note: '',
          archived_at: null,
        };
      }),
    );
    const rows = await exercises<{ name: string }>(
      db,
      'name, muscle, equipment, is_basic, per_side, custom, note, archived_at',
    );
    const byName = (x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name);
    expect(rows.sort(byName)).toEqual(expected.sort(byName));
  });

  it('measures only Plancha in seconds', async () => {
    const { db } = context();
    await start(db);
    expect((await exercises(db, 'name, measure')).filter((row) => (row as { measure: string }).measure !== 'reps')).toEqual(
      [{ name: 'Plancha', measure: 'seconds' }],
    );
  });

  it('starts once, even when called twice', async () => {
    const { db } = context();
    await start(db);
    await run(db, a, "select public.ent_save_settings('kg', 60)");
    await start(db);
    expect(await exercises(db, 'id')).toHaveLength(49);
    expect((await db.query('select unit, rest_seconds from public.ent_settings')).rows).toEqual([
      { unit: 'kg', rest_seconds: 60 },
    ]);
  });

  it('does not bring back what was archived when called again', async () => {
    const { db } = context();
    await start(db);
    const [first] = await exercises<{ id: string }>(db, 'id');
    await run(db, a, 'select public.ent_archive_exercise($1, true)', [first!.id]);
    await start(db);
    expect(await exercises(db, 'id')).toHaveLength(49);
    expect(await exercises(db, 'id, archived_at is null as active')).toContainEqual({ id: first!.id, active: false });
  });

  it('lets a starting exercise be renamed, without it coming back', async () => {
    const { db } = context();
    await start(db);
    const [squat] = (
      await db.query<{ id: string }>("select id from public.ent_exercises where name = 'Sentadilla'")
    ).rows;
    await run(
      db,
      a,
      "select public.ent_save_exercise($1, 'Sentadilla libre', 'quads', 'barbell', 'reps', false, true, '')",
      [squat!.id],
    );
    await start(db);
    const rows = await exercises(db, 'name, custom');
    expect(rows).toHaveLength(49);
    expect(rows).toContainEqual({ name: 'Sentadilla libre', custom: false });
    expect(rows).not.toContainEqual({ name: 'Sentadilla', custom: false });
  });

  it('gives each account its own list', async () => {
    const { db } = context();
    await start(db);
    await start(db, b);
    expect(await exercises(db, 'id')).toHaveLength(49);
    expect(await exercises(db, 'id', USER_B)).toHaveLength(49);
  });

  it('keeps an exercise made before starting, instead of failing on its name', async () => {
    const { db } = context();
    const id = randomUUID();
    await run(
      db,
      a,
      "select public.ent_save_exercise($1, 'sentadilla', 'quads', 'barbell', 'reps', false, false, '')",
      [id],
    );
    await start(db);
    const rows = await exercises<{ id: string; name: string }>(db, 'id, name');
    expect(rows).toHaveLength(49);
    expect(rows.filter((row) => row.name.toLowerCase() === 'sentadilla')).toEqual([{ id, name: 'sentadilla' }]);
  });
});
