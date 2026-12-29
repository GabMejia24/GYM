import { useRef } from 'react';
import { Sheet } from '@/ui/Sheet';

type Props = {
  title: string;
  text: string;
  /** Without one there is nothing to confirm: the text says why. */
  action?: string;
  onConfirm?: () => void;
  onClose: () => void;
};

/** Says what is about to happen and waits for a second tap. */
export function ConfirmSheet({ title, text, action, onConfirm, onClose }: Props) {
  // A second tap can arrive before the sheet is gone.
  const confirmed = useRef(false);

  return (
    <Sheet title={title} onClose={onClose}>
      <div className="stack">
        <p className="name">{text}</p>
        {action && (
          <button
            className="button large"
            type="button"
            onClick={() => {
              if (confirmed.current) return;
              confirmed.current = true;
              onClose();
              onConfirm?.();
            }}
          >
            {action}
          </button>
        )}
      </div>
    </Sheet>
  );
}
