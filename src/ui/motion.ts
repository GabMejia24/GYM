/** False where the person asked for less movement, or where the browser cannot animate. */
export const motionAllowed = () =>
  typeof Element.prototype.animate === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A sheet closed or replaced in this same update, while React still applies it. */
let closed: HTMLDialogElement | null = null;

/** While a whole part of the app is being taken down, no sheet leaves a copy behind. */
let dropping = false;

/**
 * For the cleanup of a layout effect around the sheets, which React runs before theirs: what
 * they showed must not stay on screen, not even as a copy.
 */
export function dropSheets() {
  dropping = true;
  queueMicrotask(() => (dropping = false));
  document.querySelectorAll('.sheet-ghost').forEach((ghost) => ghost.remove());
}

/** A copy that only looks like the sheet: nothing in it can be touched, focused or read. */
function copyOf(dialog: HTMLDialogElement) {
  const box = dialog.getBoundingClientRect();
  const ghost = document.createElement('div');
  ghost.className = 'sheet-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('inert', '');
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-ghost-backdrop';
  const panel = document.createElement('div');
  panel.className = 'sheet sheet-ghost-panel';
  Object.assign(panel.style, {
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });

  const body = dialog.firstElementChild!.cloneNode(true) as HTMLElement;
  // Cloning keeps attributes, not what was typed or picked.
  const typed = body.querySelectorAll<HTMLInputElement>('input, textarea, select');
  dialog
    .querySelectorAll<HTMLInputElement>('input, textarea, select')
    .forEach((field, i) => (typed[i]!.value = field.value));
  body.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'));

  panel.append(body);
  ghost.append(backdrop, panel);
  return { ghost, panel, scrolled: dialog.scrollTop };
}

/**
 * Called when a sheet appears; the returned function runs when it goes. However it was closed,
 * a copy animates out while the real one is already gone, so nothing waits for the animation.
 */
export function leaveSheet(dialog: HTMLDialogElement) {
  // One sheet taking the place of another does not come in again.
  if (closed && closed !== dialog) dialog.classList.add('swapped');

  return () => {
    closed = dialog;
    const copy = !dropping && motionAllowed() && dialog.open ? copyOf(dialog) : null;
    queueMicrotask(() => {
      closed = null;
      if (!copy || document.querySelector('dialog.sheet')) return;
      const { ghost, panel, scrolled } = copy;
      document.body.append(ghost);
      panel.scrollTop = scrolled;
      const remove = () => ghost.remove();
      panel.addEventListener('animationend', (event) => event.target === panel && remove());
      // In case the browser never reports the end, such as in a background tab.
      window.setTimeout(remove, 500);
    });
  };
}
