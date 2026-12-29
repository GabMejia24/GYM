-- Stage 3. Read-only history, scoped to the signed-in user.
set local lock_timeout = '5s';

create function public.ent_history(p_before timestamptz, p_before_id uuid, p_limit int)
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
revoke all on function public.ent_history(timestamptz, uuid, int) from public, anon, authenticated, service_role;
grant execute on function public.ent_history(timestamptz, uuid, int) to authenticated;

create function public.ent_cardio_history(p_before timestamptz, p_before_id uuid, p_limit int)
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
                 'id', c.id, 'op', c.op, 'activity', c.activity, 'date', c.date,
                 'started_at', c.started_at, 'seconds', c.seconds, 'manual', c.manual, 'deleted', c.deleted)
                 order by c.started_at desc, c.id desc), '[]')
          from (
            select * from public.ent_cardio k
             where k.user_id = v_user and not k.deleted
               and (p_before is null or (k.started_at, k.id) < (p_before, p_before_id))
             order by k.started_at desc, k.id desc
             limit greatest(1, least(50, p_limit))
          ) as c);
end
$$;
revoke all on function public.ent_cardio_history(timestamptz, uuid, int) from public, anon, authenticated, service_role;
grant execute on function public.ent_cardio_history(timestamptz, uuid, int) to authenticated;

create function public.ent_steps_history(p_before date, p_limit int)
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
    select coalesce(jsonb_agg(to_jsonb(t) order by t.date desc), '[]')
      from (
        select date, steps, version from public.ent_steps
         where user_id = v_user and (p_before is null or date < p_before)
         order by date desc limit greatest(1, least(50, p_limit))
      ) t);
end
$$;
revoke all on function public.ent_steps_history(date, int) from public, anon, authenticated, service_role;
grant execute on function public.ent_steps_history(date, int) to authenticated;

create function public.ent_consistency()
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
    select coalesce(jsonb_agg(to_jsonb(t) order by t.started_at, t.id), '[]')
      from (
        select id, session_id, date, started_at, week_plan from public.ent_workouts
         where user_id = v_user and finished_at is not null and not discarded
           and date >= date_trunc('week', current_date)::date - 103 * 7
      ) t);
end
$$;
revoke all on function public.ent_consistency() from public, anon, authenticated, service_role;
grant execute on function public.ent_consistency() to authenticated;

create function public.ent_exercise_history(p_exercise_id uuid)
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
    select coalesce(jsonb_agg(to_jsonb(t) order by t.started_at, t.id, t.measure), '[]')
      from (
        select w.id, w.date, w.started_at, x.measure,
               jsonb_agg(jsonb_build_object('weight', d.weight, 'unit', d.unit, 'reps', d.reps)
                         order by x.position, d.position) as done
          from public.ent_workouts w
          join public.ent_workout_exercises x on x.workout_id = w.id and x.user_id = v_user
          join public.ent_sets d on d.workout_exercise_id = x.id and d.user_id = v_user
         where w.user_id = v_user and w.finished_at is not null and not w.discarded
           and x.exercise_id = p_exercise_id
         group by w.id, x.measure
      ) t);
end
$$;
revoke all on function public.ent_exercise_history(uuid) from public, anon, authenticated, service_role;
grant execute on function public.ent_exercise_history(uuid) to authenticated;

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
