import type { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { createDb } from './db.ts';

export { createDb };

export const USER_A = '00000000-0000-4000-8000-00000000000a';
export const USER_B = '00000000-0000-4000-8000-00000000000b';

/** One database per test file; every test runs in a transaction that is rolled back. */
export function useDb<T>(seed: (db: PGlite) => Promise<T>): () => { db: PGlite; data: T } {
  let context: { db: PGlite; data: T } | undefined;
  beforeAll(async () => {
    const db = await createDb();
    context = { db, data: await seed(db) };
  }, 60_000);
  beforeEach(async () => {
    await context?.db.exec('begin');
  });
  afterEach(async () => {
    await context?.db.exec('rollback');
  });
  afterAll(async () => {
    await context?.db.close();
  });
  return () => {
    if (!context) throw new Error('database not ready');
    return context;
  };
}

/**
 * A signed-in user id, the authenticated role without a session, the anonymous
 * role, the server with the secret key, or the unrestricted superuser.
 */
export type Actor = { user: string } | 'no_session' | 'anon' | 'auth_admin' | 'service_role' | 'superuser';

async function become(db: PGlite, actor: Actor): Promise<void> {
  if (actor === 'superuser') return;
  const role = typeof actor !== 'string' || actor === 'no_session' ? 'authenticated' : actor;
  const claims = typeof actor === 'string' ? '' : JSON.stringify({ sub: actor.user, role });
  await db.query("select set_config('request.jwt.claims', $1, true)", [claims]);
  await db.exec(`set local role ${role}`);
}

/** Runs a statement as `actor` inside the current test transaction. */
export async function run<R = Record<string, unknown>>(
  db: PGlite,
  actor: Actor,
  sql: string,
  params: unknown[] = [],
): Promise<{ rows: R[]; affected: number }> {
  await become(db, actor);
  const result = await db.query<R>(sql, params);
  await db.exec('reset role');
  return { rows: result.rows, affected: result.affectedRows ?? 0 };
}

/** Asserts that the statement fails with this SQLSTATE and message, leaving the transaction usable. */
export async function fails(
  db: PGlite,
  actor: Actor,
  sql: string,
  params: unknown[],
  code: string,
  message: string,
): Promise<void> {
  await db.exec('savepoint expected_failure');
  let error: unknown;
  try {
    await become(db, actor);
    await db.query(sql, params);
  } catch (caught) {
    error = caught;
  }
  // Also restores the role and the claims set since the savepoint.
  await db.exec('rollback to savepoint expected_failure; release savepoint expected_failure');
  expect(error, `expected "${message}" from: ${sql}`).toMatchObject({
    code,
    message: expect.stringContaining(message),
  });
}

export async function insert(db: PGlite, table: string, row: Record<string, unknown>): Promise<string> {
  const columns = Object.keys(row);
  const placeholders = columns.map((_, i) => `$${i + 1}`);
  const result = await db.query<{ id?: string }>(
    `insert into public.${table} (${columns.join(', ')}) values (${placeholders.join(', ')}) returning *`,
    Object.values(row),
  );
  return result.rows[0]?.id ?? '';
}

export async function publicTables(db: PGlite): Promise<string[]> {
  const result = await db.query<{ name: string }>(
    `select c.relname as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      order by 1`,
  );
  return result.rows.map((row) => row.name);
}

