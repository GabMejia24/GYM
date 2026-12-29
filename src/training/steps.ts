import { formatNumber } from '@/gym/labels';

/** The server takes no more. */
const MAX_STEPS = 200_000;

export const formatSteps = formatNumber;

/** A whole number, with or without its thousands marked: "8500", "8,500", "8.500", "8 500". */
export function readSteps(text: string): { steps: number } | { problem: string } {
  const found = text.trim();
  if (!found) return { problem: 'Escribe tus pasos.' };
  if (!/^(\d+|\d{1,3}([.,\s]\d{3})+)$/.test(found)) return { problem: 'Escribe solo el número, como 8,500.' };
  const steps = Number(found.replace(/\D/g, ''));
  if (steps > MAX_STEPS) return { problem: `Son demasiados: como mucho ${formatSteps(MAX_STEPS)}.` };
  return { steps };
}
