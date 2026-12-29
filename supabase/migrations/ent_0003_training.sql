-- Training app, stage 2: workouts, cardio, daily steps and the discs of the bar.
--
-- The phone keeps each workout as one document and sends it whole. It gives every
-- change a random op, and says which ops it knows about: those it read and those
-- it sent. A change replaces what is stored only if it knows the stored op, so a
-- phone with an old copy erases nothing, however much it did on its own, and a
-- repeated send creates nothing twice. Cardio does the same. Steps are a single
-- number, so there the highest version wins.
--
-- The phone keeps what is refused with P0001 or a class 22 or 23 error and retries
-- anything else: those classes are only for what can never be stored. A refused
-- call writes nothing.

-- Fail rather than queue every sign-in of the other apps behind a locked auth.users.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

alter table public.ent_settings
  add column bar_lb numeric(6,2) not null default 45 check (bar_lb between 0 and 2000),
  add column bar_kg numeric(6,2) not null default 20 check (bar_kg between 0 and 2000),
  add column plates_lb numeric(6,2)[] not null default '{45,35,25,10,5,2.5}',
  add column plates_kg numeric(6,2)[] not null default '{25,20,15,10,5,2.5,1.25}';

create table public.ent_workouts (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The phone and the change that left it as it is.
  device uuid not null,
  op uuid not null,
  session_id uuid,
  session_name text not null check (char_length(session_name) between 1 and 40 and session_name ~ '[^[:space:]]'),
  date date not null check (isfinite(date)),
  started_at timestamptz not null check (isfinite(started_at)),
  finished_at timestamptz check (isfinite(finished_at)),
  discarded boolean not null,
  -- The sessions that counted that week: at most one per day.
  week_plan uuid[] not null default '{}'
    check (cardinality(week_plan) <= 7 and array_position(week_plan, null) is null),
  feeling text check (feeling in ('low', 'good', 'strong')),
  note text not null default '' check (char_length(note) <= 500),
  unique (id, user_id),
  -- Sessions are only archived. No cascade: the deletion of the account takes both.
  foreign key (session_id, user_id) references public.ent_sessions (id, user_id)
);
create index on public.ent_workouts (user_id, started_at desc);
create index on public.ent_workouts (session_id, user_id);

-- What was planned that day, copied: editing or archiving the session or the
-- exercise afterwards changes nothing here. The same exercise may appear twice.
create table public.ent_workout_exercises (
  id uuid primary key,
  user_id uuid not null,
  workout_id uuid not null,
  exercise_id uuid not null,
  position int not null check (position > 0),
  measure text not null check (measure in ('reps', 'seconds', 'meters')),
  per_side boolean not null,
  sets int not null check (sets between 1 and 20),
  reps_min int not null check (reps_min between 1 and 600),
  reps_max int not null check (reps_max <= 600),
  rest_seconds int not null check (rest_seconds between 0 and 600),
  skipped boolean not null,
  -- When it was ticked off as done, which says nothing about its sets.
  checked_at timestamptz check (isfinite(checked_at)),
  note text not null default '' check (char_length(note) <= 500),
  check (reps_max >= reps_min),
  unique (workout_id, position),
  unique (id, user_id),
  foreign key (workout_id, user_id) references public.ent_workouts (id, user_id) on delete cascade,
  -- As for the items of a session: exercises are only archived, and this cascade
  -- is for the deletion of the account.
  foreign key (exercise_id, user_id) references public.ent_exercises (id, user_id) on delete cascade
);
create index on public.ent_workout_exercises (exercise_id, user_id);
create index on public.ent_workout_exercises (workout_id, user_id);

-- A set done, with the number and unit it was written down with.
create table public.ent_sets (
  id uuid primary key,
  user_id uuid not null,
  workout_exercise_id uuid not null,
  position int not null check (position > 0),
  weight numeric(6,2) check (weight between 0 and 2000),
  unit text not null check (unit in ('lb', 'kg')),
  reps int not null check (reps between 1 and 9999),
  rir int check (rir between 0 and 4),
  done_at timestamptz not null check (isfinite(done_at)),
  unique (workout_exercise_id, position),
  foreign key (workout_exercise_id, user_id)
    references public.ent_workout_exercises (id, user_id) on delete cascade
);
create index on public.ent_sets (workout_exercise_id, user_id);

create table public.ent_cardio (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  op uuid not null,
  activity text not null check (activity in ('walk', 'run', 'bike', 'elliptical', 'stairs')),
  date date not null check (isfinite(date)),
  started_at timestamptz not null check (isfinite(started_at)),
  seconds int not null check (seconds between 1 and 86400),
  manual boolean not null,
  -- Kept, so that a late copy from before the deletion cannot bring it back.
  deleted boolean not null
);
create index on public.ent_cardio (user_id, started_at desc);

create table public.ent_steps (
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null check (isfinite(date)),
  version bigint not null check (version > 0),
  steps int not null check (steps between 0 and 200000),
  primary key (user_id, date)
);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Creates the workout or replaces all of it, and answers 'saved'. p_op is the
-- change being sent and p_known the ops the phone knows about. In this order:
--
-- - The stored op is p_op: a repeat after a lost answer. 'saved', before the
--   contents are looked at, so it is never refused for what has changed since.
-- - The stored op is in p_known: the phone has seen what it replaces, so it is
--   replaced, whichever phone left it there. Continuing on another one is just
--   this, with the op that ent_load gave.
-- - Otherwise nothing is written: other_device when another phone left it, and
--   out_of_date when this one did.
--
-- A key that may be null has to be there all the same: left out, it is more likely
-- a mistake of the phone than a value to erase.
--
-- Exercises and session must be of the caller, but may be archived: the training
-- happened before the phone knew.
create function public.ent_save_workout(p_device uuid, p_op uuid, p_known uuid[], p_workout jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
  v_id uuid := (p_workout ->> 'id')::uuid;
  v_owner uuid;
  v_device uuid;
  v_op uuid;
  v_session uuid;
  v_exercises jsonb := p_workout -> 'exercises';
  v_week jsonb := p_workout -> 'week_plan';
  v_plan uuid[];
begin
  if p_device is null or p_op is null or v_id is null then
    raise exception 'missing_value';
  end if;
  select w.user_id, w.device, w.op into v_owner, v_device, v_op
    from public.ent_workouts w where w.id = v_id;
  if v_owner <> v_user then
    raise exception 'not_found';
  end if;
  if v_op = p_op then
    return 'saved';
  end if;
  -- "is not true": a null list, or one with nulls, knows nothing.
  if v_owner is not null and (v_op = any (p_known)) is not true then
    if v_device <> p_device then
      raise exception 'other_device';
    end if;
    raise exception 'out_of_date';
  end if;

  -- Each list is checked before it is walked.
  if jsonb_typeof(v_exercises) is distinct from 'array' or jsonb_typeof(v_week) is distinct from 'array'
     or not p_workout ?& array['session_id', 'finished_at', 'feeling'] then
    raise exception 'missing_value';
  end if;
  if jsonb_array_length(v_exercises) > 30 then
    raise exception 'too_many_items';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_exercises) as t (e)
     where t.e ->> 'id' is null or t.e ->> 'exercise_id' is null
        or jsonb_typeof(t.e -> 'done') is distinct from 'array' or not t.e ?& array['checked_at']
  ) then
    raise exception 'missing_value';
  end if;
  if exists (select 1 from jsonb_array_elements(v_exercises) as t (e) where jsonb_array_length(t.e -> 'done') > 20) then
    raise exception 'too_many_items';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(v_exercises) as t (e)
      cross join jsonb_array_elements(t.e -> 'done') as s (d)
     where s.d ->> 'id' is null or not s.d ?& array['weight', 'rir']
  ) then
    raise exception 'missing_value';
  end if;
  if (select count(distinct (t.e ->> 'id')::uuid) < count(*)
        from jsonb_array_elements(v_exercises) as t (e))
     or (select count(distinct (s.d ->> 'id')::uuid) < count(*)
           from jsonb_array_elements(v_exercises) as t (e)
           cross join jsonb_array_elements(t.e -> 'done') as s (d)) then
    raise exception 'duplicate_item';
  end if;

  v_session := (p_workout ->> 'session_id')::uuid;
  if v_session is not null and not exists (
    select 1 from public.ent_sessions s where s.id = v_session and s.user_id = v_user
  ) then
    raise exception 'not_found';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_exercises) as t (e)
     where not exists (
       select 1 from public.ent_exercises x
        where x.id = (t.e ->> 'exercise_id')::uuid and x.user_id = v_user)
  ) then
    raise exception 'not_found';
  end if;
  v_plan := array(
    select w.id::uuid from jsonb_array_elements_text(v_week) with ordinality as w (id, position)
     order by w.position);

  if v_owner is null then
    insert into public.ent_workouts (
      id, user_id, device, op, session_id, session_name, date, started_at, finished_at,
      discarded, week_plan, feeling, note)
    values (
      v_id, v_user, p_device, p_op, v_session, p_workout ->> 'session_name', (p_workout ->> 'date')::date,
      (p_workout ->> 'started_at')::timestamptz, (p_workout ->> 'finished_at')::timestamptz,
      (p_workout ->> 'discarded')::boolean, v_plan, p_workout ->> 'feeling', p_workout ->> 'note');
  else
    update public.ent_workouts w set
      device = p_device, op = p_op, session_id = v_session,
      session_name = p_workout ->> 'session_name', date = (p_workout ->> 'date')::date,
      started_at = (p_workout ->> 'started_at')::timestamptz,
      finished_at = (p_workout ->> 'finished_at')::timestamptz,
      discarded = (p_workout ->> 'discarded')::boolean, week_plan = v_plan,
      feeling = p_workout ->> 'feeling', note = p_workout ->> 'note'
     where w.id = v_id;
  end if;

  -- All out and in again, the sets with their exercise.
  delete from public.ent_workout_exercises x where x.workout_id = v_id;
  -- What is left with one of these ids belongs to another workout.
  if exists (
    select 1
      from jsonb_array_elements(v_exercises) as t (e)
      join public.ent_workout_exercises x on x.id = (t.e ->> 'id')::uuid
  ) or exists (
    select 1
      from jsonb_array_elements(v_exercises) as t (e)
      cross join jsonb_array_elements(t.e -> 'done') as s (d)
      join public.ent_sets d on d.id = (s.d ->> 'id')::uuid
  ) then
    raise exception 'not_found';
  end if;
  insert into public.ent_workout_exercises (
    id, user_id, workout_id, exercise_id, position, measure, per_side, sets, reps_min, reps_max,
    rest_seconds, skipped, checked_at, note)
  select (t.e ->> 'id')::uuid, v_user, v_id, (t.e ->> 'exercise_id')::uuid, t.position, t.e ->> 'measure',
         (t.e ->> 'per_side')::boolean, (t.e ->> 'sets')::int, (t.e ->> 'reps_min')::int,
         (t.e ->> 'reps_max')::int, (t.e ->> 'rest_seconds')::int, (t.e ->> 'skipped')::boolean,
         (t.e ->> 'checked_at')::timestamptz, t.e ->> 'note'
    from jsonb_array_elements(v_exercises) with ordinality as t (e, position);
  insert into public.ent_sets (id, user_id, workout_exercise_id, position, weight, unit, reps, rir, done_at)
  select (s.d ->> 'id')::uuid, v_user, (t.e ->> 'id')::uuid, s.position, (s.d ->> 'weight')::numeric,
         s.d ->> 'unit', (s.d ->> 'reps')::int, (s.d ->> 'rir')::int, (s.d ->> 'done_at')::timestamptz
    from jsonb_array_elements(v_exercises) as t (e)
    cross join jsonb_array_elements(t.e -> 'done') with ordinality as s (d, position);
  return 'saved';
end
$$;

-- Creates or replaces the entry, by the same rule as a workout, with out_of_date
-- for any phone. Deleting one is sending it with deleted: it stays stored.
create function public.ent_save_cardio(p_op uuid, p_known uuid[], p_cardio jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
  v_id uuid := (p_cardio ->> 'id')::uuid;
  v_owner uuid;
  v_op uuid;
begin
  if p_op is null or v_id is null then
    raise exception 'missing_value';
  end if;
  select c.user_id, c.op into v_owner, v_op from public.ent_cardio c where c.id = v_id;
  if v_owner <> v_user then
    raise exception 'not_found';
  end if;
  if v_op = p_op then
    return 'saved';
  end if;
  if v_owner is not null and (v_op = any (p_known)) is not true then
    raise exception 'out_of_date';
  end if;
  insert into public.ent_cardio (id, user_id, op, activity, date, started_at, seconds, manual, deleted)
  values (
    v_id, v_user, p_op, p_cardio ->> 'activity', (p_cardio ->> 'date')::date,
    (p_cardio ->> 'started_at')::timestamptz, (p_cardio ->> 'seconds')::int,
    (p_cardio ->> 'manual')::boolean, (p_cardio ->> 'deleted')::boolean)
  on conflict (id) do update set
    op = excluded.op, activity = excluded.activity, date = excluded.date,
    started_at = excluded.started_at, seconds = excluded.seconds, manual = excluded.manual,
    deleted = excluded.deleted
    -- The lock is per account: another one may have created this id since the check above.
    where ent_cardio.user_id = excluded.user_id;
  if not found then
    raise exception 'not_found';
  end if;
  return 'saved';
end
$$;

-- One number per day: the one with the highest version.
create function public.ent_save_steps(p_date date, p_version bigint, p_steps int)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
begin
  if p_date is null or p_version is null or p_steps is null then
    raise exception 'missing_value';
  end if;
  if exists (
    select 1 from public.ent_steps s where s.user_id = v_user and s.date = p_date and s.version >= p_version
  ) then
    return 'older';
  end if;
  insert into public.ent_steps (user_id, date, version, steps) values (v_user, p_date, p_version, p_steps)
  on conflict (user_id, date) do update set version = excluded.version, steps = excluded.steps;
  return 'saved';
end
$$;

-- The bar and the discs of one unit; those of the other stay.
create function public.ent_save_plates(p_unit text, p_bar numeric, p_plates numeric[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
  v_plates numeric(6,2)[];
begin
  if p_unit is null or p_bar is null or p_plates is null then
    raise exception 'missing_value';
  end if;
  if p_unit not in ('lb', 'kg') then
    raise exception 'invalid_unit' using errcode = 'check_violation';
  end if;
  if cardinality(p_plates) > 12 then
    raise exception 'too_many_items';
  end if;
  -- As they will be stored, so that two that round to the same one count as repeated.
  v_plates := p_plates;
  if array_ndims(v_plates) > 1
     or exists (select 1 from unnest(v_plates) as t (plate) where t.plate is null or t.plate <= 0 or t.plate > 2000)
     or (select count(distinct t.plate) < count(*) from unnest(v_plates) as t (plate)) then
    raise exception 'invalid_plates' using errcode = 'check_violation';
  end if;

  if p_unit = 'lb' then
    update public.ent_settings s set bar_lb = p_bar, plates_lb = v_plates where s.user_id = v_user;
  else
    update public.ent_settings s set bar_kg = p_bar, plates_kg = v_plates where s.user_id = v_user;
  end if;
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

-- As in ent_0001, plus the bars and discs in the settings and what stage 2 reads:
-- the workouts still open, with the phone and op of each; the finished ones of the
-- last 14 days; for each exercise,
-- the sets of the last finished workout that has any; the last 20 cardio entries;
-- and the steps of the last 60 days.
create or replace function public.ent_load()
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
        select jsonb_build_object('unit', s.unit, 'rest_seconds', s.rest_seconds,
                 'bar_lb', s.bar_lb, 'bar_kg', s.bar_kg, 'plates_lb', s.plates_lb, 'plates_kg', s.plates_kg)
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
         where w.user_id = v_user),
      'open_workouts', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', w.id, 'device', w.device, 'op', w.op, 'session_id', w.session_id,
                 'session_name', w.session_name, 'date', w.date, 'started_at', w.started_at,
                 'finished_at', w.finished_at, 'discarded', w.discarded, 'week_plan', w.week_plan,
                 'feeling', w.feeling, 'note', w.note,
                 'exercises', (
                   select coalesce(jsonb_agg(jsonb_build_object(
                            'id', x.id, 'exercise_id', x.exercise_id, 'measure', x.measure,
                            'per_side', x.per_side, 'sets', x.sets, 'reps_min', x.reps_min,
                            'reps_max', x.reps_max, 'rest_seconds', x.rest_seconds, 'skipped', x.skipped,
                            'checked_at', x.checked_at, 'note', x.note,
                            'done', (
                              select coalesce(jsonb_agg(jsonb_build_object(
                                       'id', d.id, 'weight', d.weight, 'unit', d.unit, 'reps', d.reps,
                                       'rir', d.rir, 'done_at', d.done_at) order by d.position), '[]')
                                from public.ent_sets d
                               where d.workout_exercise_id = x.id and d.user_id = v_user))
                            order by x.position), '[]')
                     from public.ent_workout_exercises x
                    where x.workout_id = w.id and x.user_id = v_user))
                 order by w.started_at desc, w.id), '[]')
          from public.ent_workouts w
         where w.user_id = v_user and w.finished_at is null and not w.discarded),
      -- For the week of the app. No upper bound: the date of the phone may be ahead.
      'recent_workouts', (
        select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'session_id', w.session_id, 'date', w.date)
                 order by w.started_at desc, w.id), '[]')
          from public.ent_workouts w
         where w.user_id = v_user and w.finished_at is not null and not w.discarded
           and w.date >= current_date - 14),
      'last_times', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'exercise_id', l.exercise_id, 'date', l.date, 'measure', l.measure, 'sets', l.sets,
                 'reps_max', l.reps_max,
                 'done', (
                   select jsonb_agg(jsonb_build_object('weight', d.weight, 'unit', d.unit, 'reps', d.reps)
                            order by d.position)
                     from public.ent_sets d
                    where d.workout_exercise_id = l.id and d.user_id = v_user))
                 order by l.exercise_id), '[]')
          from (
            -- Of each exercise: the latest workout, and in it the one with most sets done, then the first.
            select distinct on (x.exercise_id) x.exercise_id, x.id, x.measure, x.sets, x.reps_max, w.date
              from public.ent_workouts w
              join public.ent_workout_exercises x on x.workout_id = w.id
              cross join lateral (
                select count(*) as done from public.ent_sets d where d.workout_exercise_id = x.id) as n
             where w.user_id = v_user and w.finished_at is not null and not w.discarded and n.done > 0
             order by x.exercise_id, w.started_at desc, w.id, n.done desc, x.position
          ) as l),
      'cardio', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', c.id, 'op', c.op, 'activity', c.activity, 'date', c.date,
                 'started_at', c.started_at, 'seconds', c.seconds, 'manual', c.manual, 'deleted', c.deleted)
                 order by c.started_at desc, c.id), '[]')
          from (
            select * from public.ent_cardio k
             where k.user_id = v_user and not k.deleted
             order by k.started_at desc, k.id
             limit 20
          ) as c),
      -- By the date of the server, which may be a day off the one of the phone.
      'steps', (
        select coalesce(jsonb_agg(jsonb_build_object('date', s.date, 'steps', s.steps, 'version', s.version)
                 order by s.date desc), '[]')
          from public.ent_steps s
         where s.user_id = v_user and s.date > current_date - 60)));
end
$$;

-- ---------------------------------------------------------------------------
-- Access: as in ent_0001. No table for anyone, and for signed-in users only the
-- functions.
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'ent_workouts', 'ent_workout_exercises', 'ent_sets', 'ent_cardio', 'ent_steps'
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
  public.ent_load(),
  public.ent_save_workout(uuid, uuid, uuid[], jsonb),
  public.ent_save_cardio(uuid, uuid[], jsonb),
  public.ent_save_steps(date, bigint, int),
  public.ent_save_plates(text, numeric, numeric[])
from public, anon, authenticated;

grant execute on function
  public.ent_load(),
  public.ent_save_workout(uuid, uuid, uuid[], jsonb),
  public.ent_save_cardio(uuid, uuid[], jsonb),
  public.ent_save_steps(date, bigint, int),
  public.ent_save_plates(text, numeric, numeric[])
to authenticated;
