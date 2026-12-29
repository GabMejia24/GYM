import { formatNumber } from '@/gym/labels';
import type { Activity, Cardio } from '@/training/types';

export const ACTIVITIES: { value: Activity; label: string }[] = [
  { value: 'walk', label: 'Caminar' },
  { value: 'run', label: 'Correr' },
  { value: 'bike', label: 'Bicicleta' },
  { value: 'elliptical', label: 'Elíptica' },
  { value: 'stairs', label: 'Escaladora' },
];

export const activityName = (activity: Activity) => ACTIVITIES.find((a) => a.value === activity)!.label;

/** "45 s" under a minute, else rounded to whole minutes. */
export const lengthText = ({ seconds }: Pick<Cardio, 'seconds'>) =>
  seconds < 60 ? `${seconds} s` : `${formatNumber(Math.round(seconds / 60))} min`;
