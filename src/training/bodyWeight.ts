import type { BodyWeight, Unit } from '@/gym/types';
import { parseWeight } from '@/training/weights';

const KG_PER_LB = 0.45359237;

/** As the server takes it. */
const MIN = 1;
const MAX = 900;

/** In `unit`, to a tenth when it was written down in the other: half a pound is a lot here. */
export function inUnit({ weight, unit: written }: BodyWeight, unit: Unit): number {
  const value = weight ?? 0;
  if (written === unit) return value;
  return Math.round((written === 'kg' ? value / KG_PER_LB : value * KG_PER_LB) * 10) / 10;
}

export function readBodyWeight(text: string): { weight: number } | { problem: string } {
  const weight = parseWeight(text);
  if (weight === null) return { problem: 'Escribe tu peso.' };
  if (weight === 'invalid') return { problem: 'Escribe solo el número, como 172.5.' };
  return weight >= MIN && weight <= MAX ? { weight } : { problem: `Escribe un peso de ${MIN} a ${MAX}.` };
}
