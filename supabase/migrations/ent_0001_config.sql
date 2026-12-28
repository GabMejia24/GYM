-- Training app, stage 1: the routine (settings, exercises, sessions and the week)
-- and the only ways to change it.
-- The database is shared with other apps: everything here is prefixed ent_ and
-- relies only on auth.users and auth.uid().
--
-- Ids come from the phone, so a change sent twice creates nothing twice.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.ent_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  unit text not null default 'lb' check (unit in ('lb', 'kg')),
  rest_seconds int not null default 90 check (rest_seconds between 0 and 600)
);

create table public.ent_exercises (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60 and name ~ '[^[:space:]]'),
  muscle text not null check (muscle in ('chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads',
                                         'hamstrings', 'glutes', 'calves', 'abs', 'other')),
  equipment text not null check (equipment in ('barbell', 'dumbbell', 'machine', 'bodyweight')),
  measure text not null default 'reps' check (measure in ('reps', 'seconds', 'meters')),
  per_side boolean not null default false,
  is_basic boolean not null default false,
  note text not null default '' check (char_length(note) <= 500),
  custom boolean not null default true,
  archived_at timestamptz,
  unique (id, user_id)
);
create unique index on public.ent_exercises (user_id, lower(btrim(name))) where archived_at is null;

create table public.ent_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40 and name ~ '[^[:space:]]'),
  optional boolean not null default false,
  -- Goes up with every change, so that a save made on an older copy is told apart.
  revision int not null default 1,
  archived_at timestamptz,
  unique (id, user_id)
);
create unique index on public.ent_sessions (user_id, lower(btrim(name))) where archived_at is null;

create table public.ent_session_items (
  id uuid primary key,
  user_id uuid not null,
  session_id uuid not null,
  exercise_id uuid not null,
  position int not null check (position > 0),
  sets int not null check (sets between 1 and 10),
  reps_min int not null check (reps_min between 1 and 600),
  reps_max int not null check (reps_max <= 600),
  rest_seconds int check (rest_seconds between 0 and 600),  -- null: the usual rest
  check (reps_max >= reps_min),
  unique (session_id, position),
  unique (session_id, exercise_id),
  foreign key (session_id, user_id) references public.ent_sessions (id, user_id) on delete cascade,
  -- Exercises are only archived: this cascade is for the deletion of the account, which reaches
  -- them before it reaches the items through their sessions.
  foreign key (exercise_id, user_id) references public.ent_exercises (id, user_id) on delete cascade
);
create index on public.ent_session_items (exercise_id, user_id);

create table public.ent_week (
  user_id uuid not null references auth.users (id) on delete cascade,
  weekday int not null check (weekday between 1 and 7),
  session_id uuid not null,
  primary key (user_id, weekday),
  foreign key (session_id, user_id) references public.ent_sessions (id, user_id)
);
create index on public.ent_week (session_id, user_id);

-- ---------------------------------------------------------------------------
-- Helpers (the client cannot call them)
-- ---------------------------------------------------------------------------

-- The caller, once no other change of the same account is running: what a
-- function checks stays true until it has written.
create function public.ent_lock()
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_found';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ent:' || v_user::text, 0));
  return v_user;
end
$$;

-- A name without its outer whitespace of any kind: btrim alone only takes spaces.
create function public.ent_trim(p_text text)
returns text
language sql immutable
set search_path = ''
as $$
  select regexp_replace(p_text, '^[[:space:]]+|[[:space:]]+$', '', 'g')
$$;

-- ---------------------------------------------------------------------------
-- Functions
--
-- An id of another account answers like one that does not exist. 23505 reaches
-- the app only for a repeated name.
-- ---------------------------------------------------------------------------

-- Everything of the caller, which is all the app reads. One statement, so that no
-- change can land between its parts, and one value, so that no row limit cuts it.
-- Settings are null until the account has started; sessions are the active ones.
create function public.ent_load()
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_found';
  end if;
  return (
    select jsonb_build_object(
      'settings', (
        select jsonb_build_object('unit', s.unit, 'rest_seconds', s.rest_seconds)
          from public.ent_settings s
         where s.user_id = v_user),
      'exercises', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', e.id, 'name', e.name, 'muscle', e.muscle, 'equipment', e.equipment,
                 'measure', e.measure, 'per_side', e.per_side, 'is_basic', e.is_basic, 'note', e.note,
                 'custom', e.custom, 'archived', e.archived_at is not null) order by e.name, e.id), '[]')
          from public.ent_exercises e
         where e.user_id = v_user),
      'sessions', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', s.id, 'name', s.name, 'optional', s.optional, 'revision', s.revision,
                 'items', (
                   select coalesce(jsonb_agg(jsonb_build_object(
                            'id', i.id, 'exercise_id', i.exercise_id, 'sets', i.sets, 'reps_min', i.reps_min,
                            'reps_max', i.reps_max, 'rest_seconds', i.rest_seconds) order by i.position), '[]')
                     from public.ent_session_items i
                    where i.session_id = s.id and i.user_id = v_user)) order by s.name, s.id), '[]')
          from public.ent_sessions s
         where s.user_id = v_user and s.archived_at is null),
      'week', (
        select coalesce(jsonb_agg(jsonb_build_object('weekday', w.weekday, 'session_id', w.session_id)
                 order by w.weekday), '[]')
          from public.ent_week w
         where w.user_id = v_user)));
end
$$;

-- Only changes them: ent_start creates them, and their absence says it has not run.
create function public.ent_save_settings(p_unit text, p_rest_seconds int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
begin
  update public.ent_settings s set unit = p_unit, rest_seconds = p_rest_seconds where s.user_id = v_user;
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

-- Creates the exercise with this id, or changes it. custom stays as it was. The
-- measure stays while an active session has the exercise: its ranges are numbers
-- in that measure.
create function public.ent_save_exercise(
  p_id uuid, p_name text, p_muscle text, p_equipment text, p_measure text,
  p_per_side boolean, p_is_basic boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
  v_owner uuid;
  v_archived timestamptz;
  v_measure text;
begin
  if p_id is null then
    raise exception 'missing_value';
  end if;
  select e.user_id, e.archived_at, e.measure into v_owner, v_archived, v_measure
    from public.ent_exercises e where e.id = p_id;

  if not found then
    insert into public.ent_exercises (id, user_id, name, muscle, equipment, measure, per_side, is_basic, note)
    values (p_id, v_user, public.ent_trim(p_name), p_muscle, p_equipment, p_measure, p_per_side, p_is_basic, p_note);
  elsif v_owner <> v_user or v_archived is not null then
    raise exception 'not_found';
  else
    if p_measure <> v_measure and exists (
      select 1
        from public.ent_session_items i
        join public.ent_sessions s on s.id = i.session_id
       where i.exercise_id = p_id and s.archived_at is null
    ) then
      raise exception 'measure_in_use';
    end if;
    update public.ent_exercises e set
      name = public.ent_trim(p_name), muscle = p_muscle, equipment = p_equipment, measure = p_measure,
      per_side = p_per_side, is_basic = p_is_basic, note = p_note
     where e.id = p_id;
  end if;
end
$$;

create function public.ent_archive_exercise(p_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
begin
  if not exists (select 1 from public.ent_exercises e where e.id = p_id and e.user_id = v_user) then
    raise exception 'not_found';
  end if;
  if p_archived is null then
    raise exception 'missing_value';
  end if;
  if p_archived and exists (
    select 1
      from public.ent_session_items i
      join public.ent_sessions s on s.id = i.session_id
     where i.exercise_id = p_id and s.archived_at is null
  ) then
    raise exception 'exercise_in_use';
  end if;

  update public.ent_exercises e
     set archived_at = case when p_archived then coalesce(e.archived_at, now()) end
   where e.id = p_id;
end
$$;

-- Creates or replaces the session and its whole list, and answers the revision it
-- is left at. The position of an item is its place in p_items.
--
-- p_revision 0 creates; otherwise it is the revision the client last read. Sending
-- what is already stored succeeds without writing, whatever the revision says: it
-- is the retry after a lost answer. Anything else from another revision is a
-- conflict, so a repeated creation never replaces contents.
create function public.ent_save_session(p_id uuid, p_revision int, p_name text, p_optional boolean, p_items jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
  v_owner uuid;
  v_archived timestamptz;
  v_name text;
  v_optional boolean;
  v_revision int;
begin
  if p_id is null or p_revision is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'missing_value';
  end if;
  select s.user_id, s.archived_at, s.name, s.optional, s.revision
    into v_owner, v_archived, v_name, v_optional, v_revision
    from public.ent_sessions s where s.id = p_id;
  if v_owner <> v_user or v_archived is not null or (v_owner is null and p_revision <> 0) then
    raise exception 'not_found';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'too_many_items';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as t (item)
     where t.item ->> 'id' is null or t.item ->> 'exercise_id' is null
  ) then
    raise exception 'missing_value';
  end if;
  if (select count(distinct (t.item ->> 'id')::uuid) < count(*)
          or count(distinct (t.item ->> 'exercise_id')::uuid) < count(*)
        from jsonb_array_elements(p_items) as t (item)) then
    raise exception 'duplicate_item';
  end if;
  if v_owner is not null then
    -- In a jsonb array a null equals a null, such as the usual rest.
    if v_name = public.ent_trim(p_name) and v_optional = p_optional and (
      select coalesce(jsonb_agg(jsonb_build_array(
               i.id, i.exercise_id, i.sets, i.reps_min, i.reps_max, i.rest_seconds) order by i.position), '[]')
        from public.ent_session_items i
       where i.session_id = p_id
    ) = (
      select coalesce(jsonb_agg(jsonb_build_array(
               (t.item ->> 'id')::uuid, (t.item ->> 'exercise_id')::uuid, (t.item ->> 'sets')::int,
               (t.item ->> 'reps_min')::int, (t.item ->> 'reps_max')::int, (t.item ->> 'rest_seconds')::int)
               order by t.position), '[]')
        from jsonb_array_elements(p_items) with ordinality as t (item, position)
    ) then
      return v_revision;
    end if;
    if p_revision <> v_revision then
      raise exception 'conflict';
    end if;
  end if;

  -- Only for what is about to be written: an outdated copy, such as one with an exercise
  -- archived since, is a conflict first.
  if exists (
    select 1 from jsonb_array_elements(p_items) as t (item)
     where not exists (
       select 1 from public.ent_exercises e
        where e.id = (t.item ->> 'exercise_id')::uuid and e.user_id = v_user and e.archived_at is null)
  ) then
    raise exception 'not_found';
  end if;

  if v_owner is null then
    insert into public.ent_sessions (id, user_id, name, optional)
    values (p_id, v_user, public.ent_trim(p_name), p_optional)
    returning revision into v_revision;
  else
    update public.ent_sessions s
       set name = public.ent_trim(p_name), optional = p_optional, revision = s.revision + 1
     where s.id = p_id
    returning s.revision into v_revision;
  end if;

  -- All out and in again, so that reordering never collides with itself.
  delete from public.ent_session_items i where i.session_id = p_id;
  -- What is left with one of these ids belongs to another session.
  if exists (
    select 1
      from jsonb_array_elements(p_items) as t (item)
      join public.ent_session_items i on i.id = (t.item ->> 'id')::uuid
  ) then
    raise exception 'not_found';
  end if;
  insert into public.ent_session_items (
    id, user_id, session_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds)
  select (t.item ->> 'id')::uuid, v_user, p_id, (t.item ->> 'exercise_id')::uuid, t.position,
         (t.item ->> 'sets')::int, (t.item ->> 'reps_min')::int, (t.item ->> 'reps_max')::int,
         (t.item ->> 'rest_seconds')::int
    from jsonb_array_elements(p_items) with ordinality as t (item, position);
  return v_revision;
end
$$;

create function public.ent_archive_session(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
begin
  update public.ent_sessions s set archived_at = coalesce(s.archived_at, now())
   where s.id = p_id and s.user_id = v_user;
  if not found then
    raise exception 'not_found';
  end if;
  delete from public.ent_week w where w.user_id = v_user and w.session_id = p_id;
end
$$;

-- A null session leaves the day to rest.
create function public.ent_set_day(p_weekday int, p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
begin
  if p_weekday is null then
    raise exception 'missing_value';
  end if;
  -- Before the rest branch, which would otherwise accept any number.
  if p_weekday not between 1 and 7 then
    raise exception 'invalid_weekday' using errcode = 'check_violation';
  end if;
  if p_session_id is null then
    delete from public.ent_week w where w.user_id = v_user and w.weekday = p_weekday;
    return;
  end if;
  if not exists (
    select 1 from public.ent_sessions s
     where s.id = p_session_id and s.user_id = v_user and s.archived_at is null
  ) then
    raise exception 'not_found';
  end if;
  insert into public.ent_week (user_id, weekday, session_id) values (v_user, p_weekday, p_session_id)
  on conflict (user_id, weekday) do update set session_id = excluded.session_id;
end
$$;

-- ---------------------------------------------------------------------------
-- Access
--
-- Supabase grants broad privileges on new objects by default, so everything is
-- revoked first. anon gets nothing, and signed-in users no table either: they read
-- and change their rows only through the functions. The policies keep a later
-- grant to each account's own rows.
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'ent_settings', 'ent_exercises', 'ent_sessions', 'ent_session_items', 'ent_week'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format(
      'create policy owner_only on public.%I for all to authenticated
         using (user_id = (select auth.uid()))
         with check (user_id = (select auth.uid()))', t);
  end loop;
end
$$;

revoke all on function
  public.ent_lock(),
  public.ent_trim(text),
  public.ent_load(),
  public.ent_save_settings(text, int),
  public.ent_save_exercise(uuid, text, text, text, text, boolean, boolean, text),
  public.ent_archive_exercise(uuid, boolean),
  public.ent_save_session(uuid, int, text, boolean, jsonb),
  public.ent_archive_session(uuid),
  public.ent_set_day(int, uuid)
from public, anon, authenticated;

grant execute on function
  public.ent_load(),
  public.ent_save_settings(text, int),
  public.ent_save_exercise(uuid, text, text, text, text, boolean, boolean, text),
  public.ent_archive_exercise(uuid, boolean),
  public.ent_save_session(uuid, int, text, boolean, jsonb),
  public.ent_archive_session(uuid),
  public.ent_set_day(int, uuid)
to authenticated;
