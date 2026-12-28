import { useRef } from 'react';
import { changedElsewhere } from '@/gym/messages';
import type { useSessionDraft } from '@/gym/useSessionDraft';

type Props = Pick<
  ReturnType<typeof useSessionDraft>,
  'draft' | 'status' | 'touched' | 'message' | 'retry' | 'keepMine' | 'discard'
>;

/** Whether the edits of a session are saved, in words. */
export function SaveState({ draft, status, touched, message, retry, keepMine, discard }: Props) {
  const words = useRef<HTMLParagraphElement>(null);

  // The buttons go with what they answer, so the focus moves to the words first.
  function choose(action: () => void) {
    words.current!.focus();
    action();
  }

  return (
    <div className="save-state">
      {/* Always there, so that what it comes to say is announced. */}
      <p ref={words} role="status" tabIndex={-1} className="muted">
        {status === 'saving' ? 'Guardando' : status === 'saved' && touched ? 'Guardado' : ''}
      </p>
      {status === 'failed' && (
        <>
          <p className="message" role="alert">
            {message}
          </p>
          <button className="link" type="button" onClick={() => choose(retry)}>
            Reintentar
          </button>
        </>
      )}
      {status === 'conflict' && (
        <>
          <p className="message name" role="alert">
            {changedElsewhere(draft.name)}
          </p>
          <div className="buttons">
            <button className="link" type="button" onClick={() => choose(keepMine)}>
              Usar mis cambios
            </button>
            <button className="link" type="button" onClick={() => choose(discard)}>
              Descartar los míos
            </button>
          </div>
        </>
      )}
    </div>
  );
}
