import { memo, type ReactNode } from 'react';

export type SetRow =
  | { id: string; state: 'done' | 'todo'; text: string }
  /** The one being noted or corrected. */
  | { id: string; state: 'now'; editor: ReactNode };

type Props = {
  rows: SetRow[];
  /** The one just noted, whose square is stamped. */
  noted: string | null;
  onCorrect: (id: string) => void;
};

/** The sets of the exercise in order: those done, the one at hand and those to come. */
export function DoneSets({ rows, noted, onCorrect }: Props) {
  return (
    <ol className="sets" aria-label="Series">
      {rows.map((row, i) =>
        row.state === 'now' ? (
          <li key={row.id}>{row.editor}</li>
        ) : (
          <Row
            key={row.id}
            id={row.id}
            number={i + 1}
            text={row.text}
            done={row.state === 'done'}
            stamped={row.id === noted}
            onCorrect={onCorrect}
          />
        ),
      )}
    </ol>
  );
}

type RowProps = {
  id: string;
  number: number;
  text: string;
  done: boolean;
  stamped: boolean;
  onCorrect: (id: string) => void;
};

const Row = memo(function Row({ id, number, text, done, stamped, onCorrect }: RowProps) {
  if (!done) {
    return (
      <li>
        <div className="set todo">
          <span className="square" aria-hidden="true" />
          <span className="sr">Serie {number}, por hacer: </span>
          <span className="value">{text}</span>
        </div>
      </li>
    );
  }
  return (
    <li>
      <button
        className={stamped ? 'set stamped' : 'set'}
        type="button"
        aria-label={`Corregir serie ${number}: ${text}`}
        onClick={() => onCorrect(id)}
      >
        <span className="square on" aria-hidden="true" />
        <span className="value">{text}</span>
        <small aria-hidden="true">Corregir</small>
      </button>
    </li>
  );
});
