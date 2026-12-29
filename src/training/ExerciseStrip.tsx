import { memo, useEffect, useRef } from 'react';
import { stripLabel } from '@/training/setText';
import type { WorkoutExercise } from '@/training/types';
import { isDone } from '@/training/workout';

type Props = {
  exercises: WorkoutExercise[];
  nameOf: (exerciseId: string) => string;
  current: string;
  onSelect: (id: string) => void;
};

/** Every exercise as a row of squares, one per set, to go to any of them in any order. */
export function ExerciseStrip({ exercises, nameOf, current, onSelect }: Props) {
  const strip = useRef<HTMLDivElement>(null);

  // Only sideways: the page stays where it is.
  useEffect(() => {
    const row = strip.current!;
    const shown = row.querySelector<HTMLElement>('[aria-current]');
    if (shown) row.scrollLeft = shown.offsetLeft - (row.clientWidth - shown.offsetWidth) / 2;
  }, [current]);

  return (
    <div className="strip" ref={strip} role="group" aria-label="Ejercicios">
      {exercises.map((e) => (
        <Segment
          key={e.id}
          id={e.id}
          name={nameOf(e.exerciseId)}
          done={e.done.length}
          planned={e.sets}
          finished={isDone(e)}
          skipped={e.skipped}
          current={e.id === current}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

type SegmentProps = {
  id: string;
  name: string;
  done: number;
  planned: number;
  finished: boolean;
  skipped: boolean;
  current: boolean;
  onSelect: (id: string) => void;
};

/** Only plain values, so that one exercise changing paints only its own. */
const Segment = memo(function Segment({ id, name, done, planned, finished, skipped, current, onSelect }: SegmentProps) {
  // Skipped, only what was done counts; checked off, all of it is done.
  const squares = skipped ? Math.max(1, done) : Math.max(planned, done);
  const filled = !skipped && finished ? squares : done;

  return (
    <button
      type="button"
      aria-label={stripLabel(name, done, planned, finished, skipped)}
      aria-current={current ? 'step' : undefined}
      className={skipped ? 'skipped' : undefined}
      // Wide enough for its squares; past the width of the screen the row scrolls.
      style={{ minWidth: Math.max(44, squares * 7) }}
      onClick={() => onSelect(id)}
    >
      {Array.from({ length: squares }, (_, i) => (
        <i key={i} className={i < filled ? 'on' : undefined} />
      ))}
    </button>
  );
});
