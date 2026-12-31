import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Turns a backup of the app into the SQL that puts it into an empty account. It connects to nothing:
//   node supabase/tools/restore.ts backup.json <id of the account> > restore.sql

/** Every table with its columns, but the user's id, in an order in which each finds what it points at. */
export const COLUMNS: Record<string, string[]> = {
  ent_settings: ['unit', 'rest_seconds', 'bar_lb', 'bar_kg', 'plates_lb', 'plates_kg', 'last_export'],
  ent_exercises: ['id', 'name', 'muscle', 'equipment', 'measure', 'per_side', 'is_basic', 'note', 'custom', 'archived_at'],
  ent_sessions: ['id', 'name', 'optional', 'revision', 'archived_at'],
  ent_session_items: ['id', 'session_id', 'exercise_id', 'position', 'sets', 'reps_min', 'reps_max', 'rest_seconds'],
  ent_week: ['weekday', 'session_id'],
  ent_workouts: [
    'id', 'device', 'op', 'session_id', 'session_name', 'date', 'started_at', 'finished_at', 'discarded',
    'week_plan', 'feeling', 'note', 'deload',
  ],
  ent_workout_exercises: [
    'id', 'workout_id', 'exercise_id', 'position', 'measure', 'per_side', 'sets', 'reps_min', 'reps_max',
    'rest_seconds', 'skipped', 'checked_at', 'note',
  ],
  ent_sets: ['id', 'workout_exercise_id', 'position', 'weight', 'unit', 'reps', 'rir', 'done_at'],
  ent_cardio: ['id', 'op', 'activity', 'date', 'started_at', 'seconds', 'manual', 'deleted'],
  ent_steps: ['date', 'version', 'steps'],
  ent_body_weight: ['date', 'version', 'weight', 'unit'],
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

export function restoreSql(backup: unknown, user: string): string {
  if (!UUID.test(user)) throw new Error('The id of the account is not valid.');
  if (!isObject(backup) || backup.format !== 'mi-entreno') throw new Error('This is not a backup of Mi entreno.');
  if (backup.version !== 1) throw new Error(`Unknown version: ${String(backup.version)}`);
  const { tables } = backup;
  if (!isObject(tables)) throw new Error('The backup has no tables.');
  for (const name of Object.keys(tables)) {
    if (!Object.hasOwn(COLUMNS, name)) throw new Error(`Unknown table: ${name}`);
  }
  const owned = Object.keys(COLUMNS).map((name) => `exists (select 1 from public.${name} where user_id = ${quoted(user)})`);
  const lines = [
    'begin;',
    'set local standard_conforming_strings = on;',
    `do $restore$ begin\n  if ${owned.join('\n    or ')} then\n    raise exception 'The account is not empty.';\n  end if;\nend $restore$;`,
  ];
  for (const [name, columns] of Object.entries(COLUMNS)) {
    const rows = tables[name];
    if (!Array.isArray(rows) || !rows.every(isObject)) throw new Error(`Missing or damaged table: ${name}`);
    if (!rows.length) continue;
    const used = Object.keys(rows[0]!);
    for (const row of rows) {
      const unknown = Object.keys(row).find((column) => !columns.includes(column));
      if (unknown !== undefined) throw new Error(`Unknown column: ${name}.${unknown}`);
      // A column in some rows only would be stored as null in the others.
      if (Object.keys(row).length !== used.length || !used.every((column) => Object.hasOwn(row, column))) {
        throw new Error(`Damaged row in ${name}`);
      }
    }
    lines.push(
      `insert into public.${name} (user_id, ${used.join(', ')})\nselect ${quoted(user)}, ${used.join(', ')}\n` +
        `  from jsonb_populate_recordset(null::public.${name}, ${quoted(JSON.stringify(rows))}::jsonb);`,
    );
  }
  lines.push('commit;');
  return `${lines.join('\n\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , file, user] = process.argv;
  if (!file || !user) {
    console.error('Usage: node supabase/tools/restore.ts backup.json <id of the account> > restore.sql');
    process.exit(1);
  }
  process.stdout.write(restoreSql(JSON.parse(readFileSync(file, 'utf8')), user));
}
