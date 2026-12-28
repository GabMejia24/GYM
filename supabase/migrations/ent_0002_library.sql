-- Training app: the exercises every account starts with.

-- Creates the settings and the starting exercises, once: an account with a
-- settings row has already started. Names are plain data afterwards, so they can
-- be changed or archived like any other.
create function public.ent_start()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Taken before looking, so that of two first calls the second one sees the first.
  v_user uuid := public.ent_lock();
begin
  if exists (select 1 from public.ent_settings s where s.user_id = v_user) then
    return;
  end if;
  insert into public.ent_settings (user_id) values (v_user);

  insert into public.ent_exercises (id, user_id, name, muscle, equipment, measure, per_side, is_basic, custom)
  select gen_random_uuid(), v_user, t.name, t.muscle, t.equipment, t.measure, t.per_side, t.is_basic, false
    from (values
      ('Press de banca', 'chest', 'barbell', 'reps', false, true),
      ('Press inclinado con barra', 'chest', 'barbell', 'reps', false, true),
      ('Press de banca con mancuernas', 'chest', 'dumbbell', 'reps', false, true),
      ('Press inclinado con mancuernas', 'chest', 'dumbbell', 'reps', false, true),
      ('Press de pecho en máquina', 'chest', 'machine', 'reps', false, false),
      ('Aperturas en polea', 'chest', 'machine', 'reps', false, false),
      ('Aperturas en máquina', 'chest', 'machine', 'reps', false, false),
      ('Flexiones', 'chest', 'bodyweight', 'reps', false, false),
      ('Fondos en paralelas', 'chest', 'bodyweight', 'reps', false, true),
      ('Remo con barra', 'back', 'barbell', 'reps', false, true),
      ('Peso muerto', 'back', 'barbell', 'reps', false, true),
      ('Remo con mancuerna', 'back', 'dumbbell', 'reps', true, false),
      ('Jalón al pecho', 'back', 'machine', 'reps', false, true),
      ('Remo en polea', 'back', 'machine', 'reps', false, true),
      ('Remo en máquina', 'back', 'machine', 'reps', false, false),
      ('Pull-over en polea', 'back', 'machine', 'reps', false, false),
      ('Dominadas', 'back', 'bodyweight', 'reps', false, true),
      ('Press militar', 'shoulders', 'barbell', 'reps', false, true),
      ('Press de hombro con mancuernas', 'shoulders', 'dumbbell', 'reps', false, true),
      ('Elevaciones laterales', 'shoulders', 'dumbbell', 'reps', false, false),
      ('Pájaros', 'shoulders', 'dumbbell', 'reps', false, false),
      ('Press de hombro en máquina', 'shoulders', 'machine', 'reps', false, false),
      ('Elevación lateral en polea', 'shoulders', 'machine', 'reps', false, false),
      ('Face pull', 'shoulders', 'machine', 'reps', false, false),
      ('Curl con barra', 'biceps', 'barbell', 'reps', false, false),
      ('Curl con mancuernas', 'biceps', 'dumbbell', 'reps', false, false),
      ('Curl martillo', 'biceps', 'dumbbell', 'reps', false, false),
      ('Curl inclinado', 'biceps', 'dumbbell', 'reps', false, false),
      ('Curl en polea', 'biceps', 'machine', 'reps', false, false),
      ('Press cerrado', 'triceps', 'barbell', 'reps', false, true),
      ('Extensión de tríceps sobre la cabeza', 'triceps', 'dumbbell', 'reps', false, false),
      ('Extensión de tríceps en polea', 'triceps', 'machine', 'reps', false, false),
      ('Sentadilla', 'quads', 'barbell', 'reps', false, true),
      ('Zancadas', 'quads', 'dumbbell', 'reps', true, false),
      ('Sentadilla búlgara', 'quads', 'dumbbell', 'reps', true, true),
      ('Prensa', 'quads', 'machine', 'reps', false, true),
      ('Extensión de cuádriceps', 'quads', 'machine', 'reps', false, false),
      ('Sentadilla hack', 'quads', 'machine', 'reps', false, true),
      ('Peso muerto rumano', 'hamstrings', 'barbell', 'reps', false, true),
      ('Curl femoral acostado', 'hamstrings', 'machine', 'reps', false, false),
      ('Curl femoral sentado', 'hamstrings', 'machine', 'reps', false, false),
      ('Hip thrust', 'glutes', 'barbell', 'reps', false, true),
      ('Patada de glúteo en polea', 'glutes', 'machine', 'reps', true, false),
      ('Abducción de cadera', 'glutes', 'machine', 'reps', false, false),
      ('Elevación de talones de pie', 'calves', 'machine', 'reps', false, false),
      ('Elevación de talones sentado', 'calves', 'machine', 'reps', false, false),
      ('Crunch en polea', 'abs', 'machine', 'reps', false, false),
      ('Plancha', 'abs', 'bodyweight', 'seconds', false, false),
      ('Elevación de piernas', 'abs', 'bodyweight', 'reps', false, false)
    ) as t (name, muscle, equipment, measure, per_side, is_basic)
  -- A name the account already uses stays as it is, instead of blocking the start.
  on conflict do nothing;
end
$$;

revoke all on function public.ent_start() from public, anon, authenticated;
grant execute on function public.ent_start() to authenticated;
