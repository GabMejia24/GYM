import { useCallback, useEffect, useId, useRef, useState } from 'react';

/** As in the database. */
export const MAX_NOTE = 500;
/** A pause in the typing this long sends what there is. */
const PAUSE_MS = 600;

/**
 * A note that is saved when the typing pauses, and at once on leaving the field, the screen or the app.
 * Only what was typed here is saved, so a newer note from elsewhere is not written over with the old one.
 * `save` answers false when it could not.
 */
export function useNote(stored: string, save: (text: string) => boolean) {
  const [typed, setTyped] = useState<string | null>(null);
  const waiting = useRef<string | null>(null);
  const timer = useRef(0);
  const latest = useRef(save);
  latest.current = save;

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const text = waiting.current;
    if (text === null) return true;
    waiting.current = null;
    const kept = latest.current(text);
    // What could not be saved stays on screen.
    if (kept) setTyped(null);
    return kept;
  }, []);

  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
    };
  }, [flush]);

  function type(text: string) {
    setTyped(text);
    waiting.current = text;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, PAUSE_MS);
  }

  /** Whether something typed is still to be saved. */
  const pending = useCallback(() => waiting.current !== null, []);

  return { value: typed ?? stored, type, flush, pending };
}

export function NoteField({ label, note }: { label: string; note: ReturnType<typeof useNote> }) {
  const id = useId();
  const full = note.value.length >= MAX_NOTE;
  return (
    <>
      <label className="field">
        <span>{label}</span>
        <textarea
          rows={2}
          maxLength={MAX_NOTE}
          value={note.value}
          aria-describedby={full ? id : undefined}
          onChange={(event) => note.type(event.target.value)}
          onBlur={note.flush}
        />
      </label>
      {/* Always there, so that reaching the limit is announced. */}
      <p id={id} className="muted limit" role="status">
        {full ? `Máximo ${MAX_NOTE} caracteres.` : ''}
      </p>
    </>
  );
}
