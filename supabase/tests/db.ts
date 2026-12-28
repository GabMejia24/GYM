import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

/**
 * The parts of Supabase the migration relies on. `migrator` stands in for
 * Supabase's `postgres` role: not a superuser, owns the public tables. New objects
 * it creates get the broad default privileges Supabase hands out, so the
 * migration's `revoke` is really exercised. `auth_admin` stands in for the role
 * that deletes accounts and has no rights at all on `public`.
 */
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create role migrator nologin;
  create role auth_admin nologin;

  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role, migrator, auth_admin;
  grant select, references on auth.users to migrator;
  grant select, delete on auth.users to auth_admin;

  grant usage, create on schema public to migrator;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges for role migrator in schema public
    grant all on tables to anon, authenticated, service_role;
  alter default privileges for role migrator in schema public
    grant all on sequences to anon, authenticated, service_role;
  alter default privileges for role migrator in schema public
    grant all on functions to anon, authenticated, service_role;
`;

/** A database with the stub and the migrations, optionally only those up to `until`. */
export async function createDb(until?: string): Promise<PGlite> {
  const db = await PGlite.create();
  await db.exec(SUPABASE_STUB);
  const dir = new URL('../migrations/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql') && (!until || f < until)).sort();
  for (const file of files) await migrate(db, file);
  return db;
}

export async function migrate(db: PGlite, file: string): Promise<void> {
  const sql = readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
  await db.exec('set role migrator');
  await db.exec(sql);
  await db.exec('reset role');
}
