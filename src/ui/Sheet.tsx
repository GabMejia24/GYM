import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { leaveSheet } from '@/ui/motion';

type Props = {
  title: string;
  onClose: () => void;
  /** While true nothing closes the sheet, such as while it saves. */
  busy?: boolean;
  /** While true touching outside does not close it, such as with something half written. */
  keep?: boolean;
  /** What takes the focus on opening, in place of the title. */
  first?: RefObject<HTMLElement | null>;
  children: ReactNode;
};

/** A modal dialog: from the bottom on phones, centred on wide screens. */
export function Sheet({ title, onClose, busy = false, keep = false, first, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  // What had the focus before the sheet took it. Read while rendering: by the time an effect
  // runs again, as under StrictMode, it would be the sheet's own heading.
  const [opener] = useState(() => document.activeElement);
  const close = () => {
    if (!busy) onClose();
  };

  useLayoutEffect(() => leaveSheet(ref.current!), []);

  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    if (first?.current) first.current.focus();
    else dialog.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    // The dialog is removed without close(), so the browser does not give the focus back. Closing
    // it here would report a close afterwards, and under StrictMode that would dismiss the sheet.
    return () => {
      // What opened it may be gone, such as a row that moved to another list: the screen's
      // heading then takes the focus.
      const back = opener instanceof HTMLElement && opener.isConnected ? opener : null;
      (back ?? document.querySelector<HTMLElement>('main h1'))?.focus({ preventScroll: true });
    };
    // Only on opening: `first` is for that moment.
  }, [opener]);

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // Refusing the key stops the browser before it asks to cancel.
      onKeyDown={(event) => {
        if (busy && event.key === 'Escape') event.preventDefault();
      }}
      // A browser may close it all the same, such as on a second Back.
      onClose={() => {
        if (busy) ref.current!.showModal();
        else onClose();
      }}
      onClick={(event) => {
        // Only the backdrop reports the dialog itself as the target.
        if (event.target === ref.current && !keep) close();
      }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id={heading} tabIndex={-1}>
            {title}
          </h2>
          <button className="link" type="button" disabled={busy} onClick={close}>
            Cerrar
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
