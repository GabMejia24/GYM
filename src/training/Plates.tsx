import { formatNumber } from '@/gym/labels';
import type { Unit } from '@/gym/types';
import { platesPerSide } from '@/training/weights';

type Props = {
  /** The weight of the set at hand, in `unit`; null while there is none. */
  weight: number | null;
  unit: Unit;
  bar: number;
  plates: number[];
};

/** As many discs as fit drawn in a row; the text says them all. */
const MAX_DRAWN = 10;

/** "45 + 45 + 10", and from three of one size "8 × 45 + 10". The discs come largest first. */
function listed(plates: number[]) {
  return [...new Set(plates)]
    .flatMap((size) => {
      const count = plates.filter((plate) => plate === size).length;
      return count > 2 ? `${count} × ${formatNumber(size)}` : Array<string>(count).fill(formatNumber(size));
    })
    .join(' + ');
}

/** What to put on each side of the bar. */
export function Plates({ weight, unit, bar, plates }: Props) {
  if (weight === null) return <p className="muted">Escribe el peso para ver los discos.</p>;

  const found = platesPerSide(weight, bar, plates);
  const largest = Math.max(...plates, 0);
  const barText = `barra de ${formatNumber(bar)}`;
  const missing = found.missing ? `Faltan ${formatNumber(found.missing)} por lado` : '';
  let text = found.plates.length ? `${listed(found.plates)} ${unit} por lado, ${barText}` : 'Solo la barra';
  if (missing) text += `. ${missing}`;
  if (weight > bar && !plates.length) text = 'No tienes discos en Ajustes.';
  if (weight < bar) text = `Pesa menos que la barra, de ${formatNumber(bar)} ${unit}.`;

  return (
    <div className="plates">
      <p className="muted">
        Discos por lado para {formatNumber(weight)} {unit}
      </p>
      {found.plates.length > 0 && (
        <div className="drawing" aria-hidden="true">
          <u />
          {found.plates.slice(0, MAX_DRAWN).map((plate, i) => (
            // The larger the disc, the taller.
            <i key={i} style={{ height: 24 + (48 * plate) / largest }} />
          ))}
          <u />
        </div>
      )}
      <p className="name">{text}</p>
    </div>
  );
}
