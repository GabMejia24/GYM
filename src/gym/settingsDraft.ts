import type { GymApi } from '@/gym/api';
import type { GymData, Result } from '@/gym/types';

type Settings = GymData['settings'];

export type SettingsDraft = ReturnType<typeof createSettingsDraft>;

/**
 * The changed settings of one account, apart from any screen. One request at a time; meanwhile
 * only the last change is remembered, and it goes when that one ends. After a failure the change
 * is dropped, so the saved settings show again, and the message stays until another change.
 */
export function createSettingsDraft(
  run: (change: (api: GymApi) => Promise<void>) => Promise<Result>,
  changed: () => void,
) {
  let pending: Settings | undefined;
  let message = '';

  async function send() {
    for (;;) {
      const sent = pending!;
      const result = await run((api) => api.saveSettings(sent));
      if (!result.ok) message = result.message;
      else if (pending !== sent) continue;
      break;
    }
    pending = undefined;
    changed();
  }

  return {
    /** What is not known to be saved yet. */
    pending: () => pending,
    /** Why the last change was not saved; empty when it was. */
    message: () => message,
    change(next: Settings) {
      const idle = !pending;
      pending = next;
      message = '';
      changed();
      if (idle) void send();
    },
    dismiss() {
      message = '';
      changed();
    },
  };
}
