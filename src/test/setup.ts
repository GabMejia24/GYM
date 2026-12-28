import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// Vitest globals are off, so Testing Library cannot register cleanup by itself.
// And then what the app keeps on the device, so it does not reach the next test.
afterEach(() => {
  cleanup();
  window.localStorage?.clear();
});

// One second, the default, is not enough for the first screen of a file on a busy machine.
configure({ asyncUtilTimeout: 5000 });

// jsdom does not implement scrolling.
window.scrollTo = () => {};

// jsdom may lack parts of <dialog>: opening, closing and the Escape key.
const dialog = window.HTMLDialogElement?.prototype;
if (dialog && typeof dialog.showModal !== 'function') {
  dialog.showModal = function showModal() {
    this.open = true;
  };
  dialog.close = function close() {
    this.open = false;
  };
}
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  [...document.querySelectorAll('dialog[open]')].at(-1)?.dispatchEvent(new Event('cancel', { cancelable: true }));
});
