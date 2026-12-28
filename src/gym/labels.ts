import type { Equipment, Exercise, Muscle, SessionItem } from '@/gym/types';

export const MUSCLE_LABEL: Record<Muscle, string> = {
  chest: 'Pecho',
  back: 'Espalda',
  shoulders: 'Hombro',
  biceps: 'Bíceps',
  triceps: 'Tríceps',
  quads: 'Cuádriceps',
  hamstrings: 'Femoral',
  glutes: 'Glúteo',
  calves: 'Pantorrilla',
  abs: 'Abdomen',
  other: 'Otro',
};

export const EQUIPMENT_LABEL: Record<Equipment, string> = {
  barbell: 'Barra',
  dumbbell: 'Mancuernas',
  machine: 'Máquina o polea',
  bodyweight: 'Peso corporal',
};

/** 90 → "1:30", 45 → "45 s". */
export function formatRest(seconds: number): string {
  if (!seconds) return 'Sin descanso';
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** After what an item asks for: its own rest, nothing for the usual one. */
export function restNote(restSeconds: number | null): string {
  if (restSeconds === null) return '';
  return restSeconds ? ` · descanso ${formatRest(restSeconds)}` : ' · sin descanso';
}

const UNIT = { reps: '', seconds: ' s', meters: ' m' } as const;

/** "3 series de 8 a 12", "2 series de 30 a 60 s por lado". */
export function describeItem(
  { sets, repsMin, repsMax }: Pick<SessionItem, 'sets' | 'repsMin' | 'repsMax'>,
  { measure, perSide }: Pick<Exercise, 'measure' | 'perSide'>,
): string {
  const range = repsMin === repsMax ? repsMin : `${repsMin} a ${repsMax}`;
  return `${sets} ${sets === 1 ? 'serie' : 'series'} de ${range}${UNIT[measure]}${perSide ? ' por lado' : ''}`;
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export const bySpanishName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es');

/** The active ones whose name or muscle has every word, without accents, in Spanish order. */
export function searchExercises(list: Exercise[], text: string): Exercise[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  return list
    .filter((exercise) => {
      if (exercise.archived) return false;
      const haystack = plain(`${exercise.name} ${MUSCLE_LABEL[exercise.muscle]}`);
      return words.every((word) => haystack.includes(word));
    })
    .sort(bySpanishName);
}
