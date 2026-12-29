// SEED=1 of devServer.ts: a made-up routine and a little made-up training.
import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';

/** Name, sets and the range of repetitions. */
type Line = [exercise: string, sets: number, repsMin: number, repsMax: number];

const SESSIONS: { name: string; days: number[]; lines: Line[] }[] = [
  {
    name: 'Empuje',
    days: [1, 4],
    lines: [
      ['Press de banca', 4, 6, 8],
      ['Press militar', 3, 8, 10],
      ['Extensión de tríceps en polea', 3, 10, 15],
    ],
  },
  {
    name: 'Pierna',
    days: [2],
    lines: [
      ['Sentadilla', 4, 6, 8],
      ['Curl femoral sentado', 3, 10, 12],
    ],
  },
];

export async function seedDemo(db: PGlite, userId: string): Promise<void> {
  /** Calls a function of the app as the signed-in user. */
  async function call(name: string, ...args: unknown[]): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: userId, role: 'authenticated' }),
      ]);
      await tx.exec('set local role authenticated');
      const placeholders = args.map((_, i) => `$${i + 1}`).join(', ');
      await tx.query(`select public.${name}(${placeholders})`, args);
    });
  }

  await call('ent_start');
  const { rows: exercises } = await db.query<{ id: string; name: string }>(
    'select id, name from public.ent_exercises where user_id = $1',
    [userId],
  );
  const exercise = (name: string) => exercises.find((e) => e.name === name)!.id;

  for (const { name, days, lines } of SESSIONS) {
    const id = randomUUID();
    const items = lines.map(([line, sets, repsMin, repsMax]) => ({
      id: randomUUID(),
      exercise_id: exercise(line),
      sets,
      reps_min: repsMin,
      reps_max: repsMax,
      rest_seconds: null,
    }));
    await call('ent_save_session', id, 0, name, false, JSON.stringify(items));
    for (const day of days) await call('ent_set_day', day, id);
    if (name === 'Empuje') {
      for (let week = 8; week >= 0; week--) {
        const workout = done(id, name, items, week);
        await call('ent_save_workout', randomUUID(), randomUUID(), [], JSON.stringify(workout));
      }
    }
  }

  const walk = { id: randomUUID(), activity: 'walk', ...yesterday(), seconds: 1500, manual: true, deleted: false };
  await call('ent_save_cardio', randomUUID(), [], JSON.stringify(walk));
  await call('ent_save_steps', yesterday().date, 1, 6000);
}

/** Dates relative to today, so that they stay among what the app reads. */
function yesterday(): { date: string; started_at: string } {
  const at = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return { date: at.toISOString().slice(0, 10), started_at: at.toISOString() };
}

type Planned = { exercise_id: string; sets: number; reps_min: number; reps_max: number };

/** A finished workout of the session, with every set at the bottom of its range. */
function done(sessionId: string, name: string, items: Planned[], week: number) {
  const start = new Date(Date.now() - (7 * week + 1) * 86400000);
  const when = { date: start.toISOString().slice(0, 10), started_at: start.toISOString() };
  return {
    id: randomUUID(),
    session_id: sessionId,
    session_name: name,
    ...when,
    finished_at: new Date(start.getTime() + 1800000).toISOString(),
    discarded: false,
    week_plan: [sessionId],
    feeling: 'good',
    note: '',
    exercises: items.map(({ exercise_id, sets, reps_min, reps_max }) => ({
      id: randomUUID(),
      exercise_id,
      measure: 'reps',
      per_side: false,
      sets,
      reps_min,
      reps_max,
      rest_seconds: 90,
      skipped: false,
      checked_at: null,
      note: '',
      done: Array.from({ length: sets }, () => ({
        id: randomUUID(),
        weight: 50 - week * 2.5,
        unit: 'lb',
        reps: reps_min,
        rir: null,
        done_at: when.started_at,
      })),
    })),
  };
}
