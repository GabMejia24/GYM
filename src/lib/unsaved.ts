import { useSyncExternalStore } from 'react';

// Whether there are changes that only this page's memory has. Kept apart from the account's
// screens, for what is mounted outside them: the update notice.

/** `saving`: on their way. `failed`: something could not be saved and waits for the user. */
export type Unsaved = 'none' | 'saving' | 'failed';

let unsaved: Unsaved = 'none';
const listeners = new Set<() => void>();

export const unsavedState = () => unsaved;

export function setUnsaved(value: Unsaved) {
  unsaved = value;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useUnsaved = () => useSyncExternalStore(subscribe, unsavedState);
