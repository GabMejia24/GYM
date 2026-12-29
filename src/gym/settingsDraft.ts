import type { GymApi } from '@/gym/api';
import type { GymData, Result, Unit } from '@/gym/types';

type Settings = GymData['settings'];
/** What of the settings changed: the unit and rest go together, the bar and discs of each unit apart. */
type Part = 'general' | Unit;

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
  const changes = new Set<Part>();

  async function send() {
    while (changes.size) {
      const sent = pending!;
      const parts = [...changes];
      changes.clear();
      const result = await run(async (api) => {
        for (const part of parts) {
          if (part === 'general') await api.saveSettings(sent);
          else await api.savePlates(part, sent.bars[part], sent.plates[part]);
        }
      });
      if (result.ok) continue;
      message = result.message;
      changes.clear();
    }
    pending = undefined;
    changed();
  }

  return {
    /** What is not known to be saved yet. */
    pending: () => pending,
    /** Why the last change was not saved; empty when it was. */
    message: () => message,
    change(next: Settings, part: Part = 'general') {
      const idle = !pending;
      pending = next;
      changes.add(part);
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
