-- Stage 4: deload weeks, body weight, sets by muscle and the backup.
--
-- An older version of the app goes on working: what it sends has no deload, and what
-- it reads only has more keys.
set local lock_timeout = '5s';

alter table public.ent_workouts add column deload boolean not null default false;
alter table public.ent_settings add column last_export timestamptz;

-- One number per day, as the steps. A day without weight is a deleted one, kept so that
-- a late send cannot bring it back.
create table public.ent_body_weight (
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null check (isfinite(date)),
  version bigint not null check (version > 0),
  weight numeric(5,2) check (weight between 1 and 900),
  unit text not null check (unit in ('lb', 'kg')),
  primary key (user_id, date)
);
alter table public.ent_body_weight enable row level security;
revoke all on table public.ent_body_weight from public, anon, authenticated;
create policy owner_only on public.ent_body_weight for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create function public.ent_save_body_weight(p_date date, p_version bigint, p_weight numeric, p_unit text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
begin
  if p_date is null or p_version is null or p_unit is null then
    raise exception 'missing_value';
  end if;
  if exists (
    select 1 from public.ent_body_weight b where b.user_id = v_user and b.date = p_date and b.version >= p_version
  ) then
    return 'older';
  end if;
  insert into public.ent_body_weight (user_id, date, version, weight, unit)
  values (v_user, p_date, p_version, p_weight, p_unit)
  on conflict (user_id, date) do update set
    version = excluded.version, weight = excluded.weight, unit = excluded.unit;
  return 'saved';
end
$$;

-- The sets done of each exercise in each finished workout since a day. The muscle is up to
-- the app, which goes by the one the exercise has now.
create function public.ent_sets_since(p_from date)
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
    select coalesce(jsonb_agg(to_jsonb(t) order by t.date, t.id, t.exercise_id), '[]')
      from (
        select w.id, w.date, x.exercise_id, count(*)::int as sets
          from public.ent_workouts w
          join public.ent_workout_exercises x on x.workout_id = w.id and x.user_id = v_user
          join public.ent_sets d on d.workout_exercise_id = x.id and d.user_id = v_user
         where w.user_id = v_user and w.finished_at is not null and not w.discarded and w.date >= p_from
         group by w.id, x.exercise_id
      ) t);
end
$$;

-- Everything the account has, archived and discarded included, without the id of the user.
-- A new table goes here and in supabase/tools/restore.ts; a test tells when it is missing.
create function public.ent_export()
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_tables jsonb := '{}';
  v_rows jsonb;
  t text;
begin
  if v_user is null then
    raise exception 'not_found';
  end if;
  foreach t in array array[
    'ent_settings', 'ent_exercises', 'ent_sessions', 'ent_session_items', 'ent_week',
    'ent_workouts', 'ent_workout_exercises', 'ent_sets',
    'ent_cardio', 'ent_steps', 'ent_body_weight'
  ] loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(x) - ''user_id'' order by to_jsonb(x)::text), ''[]'')
         from public.%I x where x.user_id = $1', t) into v_rows using v_user;
    v_tables := v_tables || jsonb_build_object(t, v_rows);
  end loop;
  return jsonb_build_object('format', 'mi-entreno', 'version', 1, 'exported_at', now(), 'tables', v_tables);
end
$$;

create function public.ent_note_export()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := public.ent_lock();
begin
  update public.ent_settings s set last_export = now() where s.user_id = v_user;
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

revoke all on function
  public.ent_save_body_weight(date, bigint, numeric, text),
  public.ent_sets_since(date),
  public.ent_export(),
  public.ent_note_export()
from public, anon, authenticated, service_role;
grant execute on function
  public.ent_save_body_weight(date, bigint, numeric, text),
  public.ent_sets_since(date),
  public.ent_export(),
  public.ent_note_export()
to authenticated;

-- As in ent_0003, plus deload.
create or replace function public.ent_save_workout(p_device uuid, p_op uuid, p_known uuid[], p_workout jsonb)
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
  -- Missing from a phone with an older version of the app: then what is stored stays.
  v_deload boolean := (p_workout ->> 'deload')::boolean;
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
      discarded, week_plan, feeling, note, deload)
    values (
      v_id, v_user, p_device, p_op, v_session, p_workout ->> 'session_name', (p_workout ->> 'date')::date,
      (p_workout ->> 'started_at')::timestamptz, (p_workout ->> 'finished_at')::timestamptz,
      (p_workout ->> 'discarded')::boolean, v_plan, p_workout ->> 'feeling', p_workout ->> 'note',
      coalesce(v_deload, false));
  else
    update public.ent_workouts w set
      device = p_device, op = p_op, session_id = v_session,
      session_name = p_workout ->> 'session_name', date = (p_workout ->> 'date')::date,
      started_at = (p_workout ->> 'started_at')::timestamptz,
      finished_at = (p_workout ->> 'finished_at')::timestamptz,
      discarded = (p_workout ->> 'discarded')::boolean, week_plan = v_plan,
      feeling = p_workout ->> 'feeling', note = p_workout ->> 'note',
      deload = coalesce(v_deload, w.deload)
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

-- As in ent_0004, plus deload.
create or replace function public.ent_history(p_before timestamptz, p_before_id uuid, p_limit int)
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
    select coalesce(jsonb_agg(jsonb_build_object(
                 'id', w.id, 'device', w.device, 'op', w.op, 'session_id', w.session_id,
                 'session_name', w.session_name, 'date', w.date, 'started_at', w.started_at,
                 'finished_at', w.finished_at, 'discarded', w.discarded, 'week_plan', w.week_plan,
                 'feeling', w.feeling, 'note', w.note, 'deload', w.deload,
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
                 order by w.started_at desc, w.id desc), '[]')
          from (
            select * from public.ent_workouts k
             where k.user_id = v_user and k.finished_at is not null and not k.discarded
               and (p_before is null or (k.started_at, k.id) < (p_before, p_before_id))
             order by k.started_at desc, k.id desc
             limit greatest(1, least(50, p_limit))
          ) as w);
end
$$;

-- As in ent_0004, plus deload, whose workouts are not a last time; the weeks trained, the
-- body weight and when the last backup was made.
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
      'bests', (
        select coalesce(jsonb_agg(to_jsonb(t) order by t.exercise_id, t.measure, t.unit, t.weight), '[]')
          from (
            select x.exercise_id, x.measure, d.weight, d.unit, max(d.reps) as reps
              from public.ent_workouts w
              join public.ent_workout_exercises x on x.workout_id = w.id and x.user_id = v_user
              join public.ent_sets d on d.workout_exercise_id = x.id and d.user_id = v_user
             where w.user_id = v_user and w.finished_at is not null and not w.discarded
             group by x.exercise_id, x.measure, d.weight, d.unit
          ) t),
      'settings', (
        select jsonb_build_object('unit', s.unit, 'rest_seconds', s.rest_seconds,
                 'bar_lb', s.bar_lb, 'bar_kg', s.bar_kg, 'plates_lb', s.plates_lb, 'plates_kg', s.plates_kg)
          from public.ent_settings s
         where s.user_id = v_user),
      'last_export', (select s.last_export from public.ent_settings s where s.user_id = v_user),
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
                 'feeling', w.feeling, 'note', w.note, 'deload', w.deload,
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
        select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'session_id', w.session_id, 'date', w.date,
                 'deload', w.deload)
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
             where w.user_id = v_user and w.finished_at is not null and not w.discarded and not w.deload and n.done > 0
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
         where s.user_id = v_user and s.date > current_date - 60),
      -- The weeks trained, by their Monday: enough of them to tell when a deload is due.
      'weeks', (
        select coalesce(jsonb_agg(to_jsonb(t) order by t.week desc), '[]')
          from (
            select date_trunc('week', w.date::timestamp)::date as week, bool_or(w.deload) as deload
              from public.ent_workouts w
             where w.user_id = v_user and w.finished_at is not null and not w.discarded
               and w.date >= current_date - 140
             group by 1
          ) as t),
      -- With the deleted days, whose version a new number has to be above.
      'body_weight', (
        select coalesce(jsonb_agg(to_jsonb(t) order by t.date desc), '[]')
          from (
            select b.date, b.weight, b.unit, b.version from public.ent_body_weight b
             where b.user_id = v_user
             order by b.date desc
             limit 400
          ) as t)));
end
$$;
