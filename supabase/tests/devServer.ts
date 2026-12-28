// Local stand-in for Supabase, to try the app without the real project:
//   npm run dev:db
// SEED=1 starts the test account with a made-up routine.
// PGlite with the real migrations. Every request runs as anon or authenticated with its claims,
// so grants and RLS are the real ones. Writes to tables are kept only so that an attempt gets
// the real 42501 refusal; of the account routes, only sign in, refresh and sign out work.
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { createDb } from './db.ts';
import { seedDemo } from './seed.ts';

export const DEV_PORT = 54340;
export const DEV_KEY = 'sb_publishable_local_test';
export const DEV_USER = {
  id: '00000000-0000-4000-8000-0000000000de',
  email: 'entreno@example.test',
  password: 'clave-inventada-1234',
};

const SECRET = randomBytes(32);
const EXPIRES_IN = 3600;
const MAX_BODY = 1_000_000;

type Json = Record<string, unknown>;
type Claims = { sub: string; role: string; exp: number; session_id: string };
type Column = { type: string };
type Schema = {
  tables: Map<string, { columns: Map<string, Column>; key: string[] }>;
  functions: Map<string, { args: Map<string, string>; required: string[]; returnsVoid: boolean }>;
};

class HttpError extends Error {
  status: number;
  body: Json;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.body = { code, message, details: null, hint: null };
  }
}

async function readSchema(db: PGlite): Promise<Schema> {
  const schema: Schema = { tables: new Map(), functions: new Map() };
  const columns = await db.query<{ t: string; c: string; type: string; key: boolean }>(
    `select c.relname as t, a.attname as c, format_type(a.atttypid, a.atttypmod) as type,
        coalesce(a.attnum = any (i.indkey), false) as key
       from pg_class c
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       left join pg_index i on i.indrelid = c.oid and i.indisprimary
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'`,
  );
  for (const { t, c, type, key } of columns.rows) {
    const table = schema.tables.get(t) ?? { columns: new Map<string, Column>(), key: [] };
    table.columns.set(c, { type });
    if (key) table.key.push(c);
    schema.tables.set(t, table);
  }
  const functions = await db.query<{ name: string; names: string[] | null; types: string[]; void: boolean; defaults: number }>(
    `select p.proname as name, p.proargnames as names, p.prorettype = 'void'::regtype as void,
        p.pronargdefaults as defaults,
        array(select format_type(t, null) from unnest(p.proargtypes) with ordinality u (t, n) order by n) as types
       from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype`,
  );
  for (const row of functions.rows) {
    const args = new Map(row.types.map((type, i) => [row.names?.[i] ?? '', type]));
    // Only the last arguments have defaults.
    const required = [...args.keys()].slice(0, args.size - row.defaults);
    schema.functions.set(row.name, { args, required, returnsVoid: row.void });
  }
  return schema;
}

// -- Tokens -------------------------------------------------------------------

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const sign = (data: string) => createHmac('sha256', SECRET).update(data).digest('base64url');

function createToken(sessionId: string): { token: string; expiresAt: number } {
  const expiresAt = Math.floor(Date.now() / 1000) + EXPIRES_IN;
  const claims = {
    sub: DEV_USER.id,
    role: 'authenticated',
    aud: 'authenticated',
    email: DEV_USER.email,
    session_id: sessionId,
    exp: expiresAt,
  };
  const data = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`;
  return { token: `${data}.${sign(data)}`, expiresAt };
}

function verifyToken(token: string): Claims | null {
  const [head, body, signature] = token.split('.');
  if (!head || !body || !signature) return null;
  const expected = Buffer.from(sign(`${head}.${body}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const claims = JSON.parse(Buffer.from(body, 'base64url').toString()) as Claims;
  return claims.exp > Date.now() / 1000 ? claims : null;
}

// -- Auth ---------------------------------------------------------------------

const USER = {
  id: DEV_USER.id,
  aud: 'authenticated',
  role: 'authenticated',
  email: DEV_USER.email,
  email_confirmed_at: '2026-01-01T00:00:00Z',
  created_at: '2026-01-01T00:00:00Z',
  app_metadata: { provider: 'email' },
  user_metadata: {},
};

type Reply = { status: number; body?: string; headers?: Record<string, string> };

const reply = (status: number, body?: unknown): Reply => ({
  status,
  body: body === undefined ? undefined : JSON.stringify(body),
});
const authError = (status: number, code: string, msg: string) => reply(status, { code: status, error_code: code, msg });

/** Refresh token -> session id. */
function authRoutes(sessions: Map<string, string>) {
  const issue = (sessionId: string): Reply => {
    const refresh = randomUUID();
    sessions.set(refresh, sessionId);
    const { token, expiresAt } = createToken(sessionId);
    return reply(200, {
      access_token: token,
      token_type: 'bearer',
      expires_in: EXPIRES_IN,
      expires_at: expiresAt,
      refresh_token: refresh,
      user: USER,
    });
  };

  return (method: string, url: URL, claims: Claims | null, body: unknown): Reply => {
    const route = `${method} ${url.pathname.slice('/auth/v1'.length)}`;
    const input = (body ?? {}) as Json;
    if (route === 'POST /token' && url.searchParams.get('grant_type') === 'password') {
      return input.email === DEV_USER.email && input.password === DEV_USER.password
        ? issue(randomUUID())
        : authError(400, 'invalid_credentials', 'Invalid login credentials');
    }
    if (route === 'POST /token' && url.searchParams.get('grant_type') === 'refresh_token') {
      const refresh = String(input.refresh_token);
      const sessionId = sessions.get(refresh);
      if (!sessionId) return authError(400, 'refresh_token_not_found', 'Invalid Refresh Token');
      sessions.delete(refresh);
      return issue(sessionId);
    }
    if (route === 'GET /user') {
      return claims ? reply(200, USER) : authError(401, 'bad_jwt', 'invalid JWT');
    }
    if (route === 'POST /logout') {
      for (const [refresh, sessionId] of sessions) {
        if (sessionId === claims?.session_id) sessions.delete(refresh);
      }
      return reply(204);
    }
    return authError(404, 'not_found', `The test server has no ${route}`);
  };
}

// -- REST ---------------------------------------------------------------------

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

function tableOf(schema: Schema, name: string) {
  const table = schema.tables.get(name);
  if (!table) throw new HttpError(404, 'PGRST205', `Could not find the table 'public.${name}'`);
  return table;
}

function column(table: ReturnType<typeof tableOf>, name: string): string {
  if (!table.columns.has(name)) throw new HttpError(400, '42703', `column ${name} does not exist`);
  return quote(name);
}

const list = (value: string) => value.split(',').map((part) => part.trim().replace(/^"(.*)"$/, '$1'));

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

/** eq, gt and is, which is all the app uses. Values go as parameters. */
function where(table: ReturnType<typeof tableOf>, query: URLSearchParams, params: unknown[]): string {
  const conditions: string[] = [];
  for (const [name, filter] of query) {
    if (RESERVED.has(name)) continue;
    const dot = filter.indexOf('.');
    const operator = filter.slice(0, dot);
    const value = filter.slice(dot + 1);
    const compare = { eq: '=', gt: '>' }[operator];
    if (compare) {
      params.push(value);
      conditions.push(`t.${column(table, name)} ${compare} $${params.length}`);
    } else if (operator === 'is' && ['null', 'true', 'false'].includes(value)) {
      conditions.push(`t.${column(table, name)} is ${value}`);
    } else {
      throw new HttpError(400, 'PGRST100', `The test server does not support the filter ${name}=${filter}`);
    }
  }
  return conditions.length ? ` where ${conditions.join(' and ')}` : '';
}

function orderBy(table: ReturnType<typeof tableOf>, order: string | null): string {
  if (!order) return '';
  const terms = list(order).map((term) => {
    const [name = '', ...options] = term.split('.');
    const words = options.map((option) => {
      const word = { asc: 'asc', desc: 'desc', nullsfirst: 'nulls first', nullslast: 'nulls last' }[option];
      if (!word) throw new HttpError(400, 'PGRST100', `Unknown order option ${option}`);
      return word;
    });
    return [`t.${column(table, name)}`, ...words].join(' ');
  });
  return ` order by ${terms.join(', ')}`;
}

function selected(table: ReturnType<typeof tableOf>, select: string | null, prefix = ''): string {
  if (!select || select === '*') return `${prefix}*`;
  return list(select)
    .map((name) => prefix + column(table, name))
    .join(', ');
}

async function rowsAsJson(tx: Transaction, sql: string, params: unknown[]): Promise<string> {
  const { rows } = await tx.query<{ body: string }>(
    `with result as (${sql}) select coalesce(jsonb_agg(to_jsonb(result)), '[]')::text as body from result`,
    params,
  );
  return rows[0]?.body ?? '[]';
}

type RestRequest = { method: string; url: URL; prefer: string; single: boolean; body: unknown };

async function tableRequest(tx: Transaction, schema: Schema, request: RestRequest): Promise<Reply> {
  const { method, url, prefer, body } = request;
  const name = url.pathname.slice('/rest/v1/'.length);
  const table = tableOf(schema, name);
  const query = url.searchParams;
  const from = `public.${quote(name)}`;
  const representation = prefer.includes('return=representation');
  const returning = representation ? ` returning ${selected(table, query.get('select'), 't.')}` : '';
  const params: unknown[] = [];
  let sql: string;

  if (method === 'GET' || method === 'HEAD') {
    sql = `select ${selected(table, query.get('select'), 't.')} from ${from} t${where(table, query, params)}`;
    sql += orderBy(table, query.get('order'));
    for (const word of ['limit', 'offset'] as const) {
      const value = query.get(word);
      if (value !== null) sql += ` ${word} ${Number.parseInt(value, 10)}`;
    }
  } else if (method === 'POST') {
    const rows = (Array.isArray(body) ? body : [body]) as Json[];
    const given = query.get('columns');
    const names = given ? list(given) : [...new Set(rows.flatMap((row) => Object.keys(row)))];
    const columns = names.map((key) => column(table, key));
    params.push(JSON.stringify(rows));
    sql = columns.length
      ? `insert into ${from} as t (${columns.join(', ')})
         select ${columns.join(', ')} from jsonb_populate_recordset(null::${from}, $1::jsonb)`
      : `insert into ${from} as t default values`;
    if (!columns.length) params.pop();
    const resolution = /resolution=(merge|ignore)-duplicates/.exec(prefer)?.[1];
    if (resolution) {
      const target = list(query.get('on_conflict') ?? table.key.join(',')).map((key) => column(table, key));
      sql +=
        resolution === 'merge' && columns.length
          ? ` on conflict (${target.join(', ')}) do update set ${columns.map((c) => `${c} = excluded.${c}`).join(', ')}`
          : ` on conflict (${target.join(', ')}) do nothing`;
    }
    sql += returning;
  } else if (method === 'PATCH' || method === 'DELETE') {
    if (method === 'PATCH') {
      const changes = (body ?? {}) as Json;
      params.push(JSON.stringify(changes));
      const sets = Object.keys(changes).map((key) => `${column(table, key)} = r.${column(table, key)}`);
      if (!sets.length) throw new HttpError(400, 'PGRST100', 'Nothing to update');
      sql = `update ${from} t set ${sets.join(', ')} from jsonb_populate_record(null::${from}, $1::jsonb) r`;
    } else {
      sql = `delete from ${from} t`;
    }
    const filter = where(table, query, params);
    // As on Supabase, which refuses to change a whole table by accident.
    if (!filter) throw new HttpError(400, '21000', `${method} requires a WHERE clause`);
    sql += filter + returning;
  } else {
    throw new HttpError(405, 'PGRST117', `Unsupported method ${method}`);
  }

  const reading = method === 'GET' || method === 'HEAD';
  if (!reading && !representation) {
    await tx.query(sql, params);
    return reply(method === 'POST' ? 201 : 204);
  }
  const result = await rowsAsJson(tx, sql, params);
  const status = method === 'POST' ? 201 : 200;
  if (!request.single) return { status, body: result };
  const rows = JSON.parse(result) as unknown[];
  if (rows.length !== 1) {
    throw new HttpError(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned');
  }
  return reply(status, rows[0]);
}

async function rpcRequest(tx: Transaction, schema: Schema, request: RestRequest): Promise<Reply> {
  const name = request.url.pathname.slice('/rest/v1/rpc/'.length);
  const fn = schema.functions.get(name);
  const args = (request.body ?? {}) as Json;
  const keys = Object.keys(args);
  if (
    request.method !== 'POST' ||
    !fn ||
    !keys.every((key) => fn.args.has(key)) ||
    !fn.required.every((key) => keys.includes(key))
  ) {
    throw new HttpError(404, 'PGRST202', `Could not find the function public.${name}(${keys.join(', ')})`);
  }
  // Each argument is taken from the JSON body and cast to its declared type.
  const values = keys.map((key) => {
    const type = fn.args.get(key)!;
    const json = `($1::jsonb -> '${key}')`;
    const value = type.endsWith('[]')
      ? `(case when jsonb_typeof(${json}) = 'array'
           then array(select jsonb_array_elements_text(${json}))::${type}
           else ($1::jsonb ->> '${key}')::${type} end)`
      : `($1::jsonb ->> '${key}')::${type}`;
    return `${quote(key)} => ${value}`;
  });
  const call = `public.${quote(name)}(${values.join(', ')})`;
  const params = keys.length ? [JSON.stringify(args)] : [];
  if (fn.returnsVoid) {
    await tx.query(`select ${call}`, params);
    return reply(204);
  }
  const { rows } = await tx.query<{ body: string | null }>(`select to_jsonb(${call})::text as body`, params);
  return { status: 200, body: rows[0]?.body ?? 'null' };
}

function databaseError(error: unknown, claims: Claims | null): Reply {
  if (error instanceof HttpError) return reply(error.status, error.body);
  const { code, message, detail, hint } = error as { code?: string; message: string; detail?: string; hint?: string };
  let status = 400;
  if (code === '42501') status = claims ? 403 : 401;
  else if (code === '23505' || code === '23503') status = 409;
  else if (!code) status = 500;
  return reply(status, { code: code ?? '', message, details: detail ?? null, hint: hint ?? null });
}

// -- HTTP ---------------------------------------------------------------------

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'PGRST000', 'Body too large');
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, 'PGRST102', 'The body is not valid JSON');
  }
}

/** Only pages served from this machine may talk to the server. */
function cors(request: IncomingMessage, response: ServerResponse): void {
  const origin = request.headers.origin;
  if (!origin || !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)) return;
  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Vary', 'Origin');
  response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, DELETE, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', request.headers['access-control-request-headers'] ?? '*');
  response.setHeader('Access-Control-Expose-Headers', 'Content-Range');
}

export async function startServer({ port = DEV_PORT, seed = false } = {}) {
  const db = await createDb();
  await db.query('insert into auth.users (id) values ($1)', [DEV_USER.id]);
  if (seed) await seedDemo(db, DEV_USER.id);
  const schema = await readSchema(db);
  const auth = authRoutes(new Map());

  async function rest(request: IncomingMessage, url: URL, claims: Claims | null, body: unknown): Promise<Reply> {
    const restRequest: RestRequest = {
      method: request.method ?? 'GET',
      url,
      prefer: String(request.headers.prefer ?? ''),
      single: String(request.headers.accept ?? '').includes('application/vnd.pgrst.object+json'),
      body,
    };
    try {
      // PGlite has one connection; transaction() also queues the requests, one at a time.
      return await db.transaction(async (tx) => {
        await tx.query("select set_config('request.jwt.claims', $1, true)", [claims ? JSON.stringify(claims) : '']);
        await tx.exec(`set local role ${claims ? 'authenticated' : 'anon'}`);
        return url.pathname.startsWith('/rest/v1/rpc/')
          ? await rpcRequest(tx, schema, restRequest)
          : await tableRequest(tx, schema, restRequest);
      });
    } catch (error) {
      return databaseError(error, claims);
    }
  }

  async function handle(request: IncomingMessage): Promise<Reply> {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const bearer = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
    // Without a session the client sends its key as the bearer: that is anon.
    const claims = bearer && bearer !== request.headers.apikey ? verifyToken(bearer) : null;
    const body = await readBody(request);
    if (url.pathname.startsWith('/auth/v1/')) return auth(request.method ?? 'GET', url, claims, body);
    if (url.pathname.startsWith('/rest/v1/')) {
      if (bearer && bearer !== request.headers.apikey && !claims) {
        return reply(401, { code: 'PGRST301', message: 'JWT expired', details: null, hint: null });
      }
      return rest(request, url, claims, body);
    }
    return reply(404, { message: 'Not found' });
  }

  const server = createServer((request, response) => {
    cors(request, response);
    if (request.method === 'OPTIONS') {
      response.writeHead(204).end();
      return;
    }
    handle(request)
      .catch((error: unknown) => databaseError(error, null))
      .then(({ status, body }) => {
        response.writeHead(status, body === undefined ? {} : { 'Content-Type': 'application/json' });
        response.end(body);
      });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;

  return {
    url: `http://127.0.0.1:${actualPort}`,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
    },
  };
}

if (import.meta.main) {
  const seed = process.env.SEED === '1';
  const { url } = await startServer({ seed });
  console.log(`Servidor de prueba en ${url}
  VITE_SUPABASE_URL=${url}
  VITE_SUPABASE_PUBLISHABLE_KEY=${DEV_KEY}
Cuenta de prueba: ${DEV_USER.email} / ${DEV_USER.password}
Los datos se pierden al detenerlo (Ctrl+C).`);
}
