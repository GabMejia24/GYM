import { useRef } from 'react';
import type { ApiError, GymApi } from '@/gym/api';
import { useGym } from '@/gym/GymProvider';
import { draftErrorMessage, isConflict, mayHaveArrived } from '@/gym/messages';
import type { Result, Session } from '@/gym/types';

/** A session with changes that are not known to be saved. */
type Entry = {
  /** Its `revision` is the one these changes were made on. */
  draft: Session;
  sending: boolean;
  message: string;
  /** The session was changed elsewhere: nothing goes until the user chooses. */
  conflict: boolean;
  /** A save of it ended badly: still true while it is tried again. */
  failed: boolean;
  /** What was sent and may have been saved, though no answer says so. */
  unconfirmed?: Session;
};

/** What the database compares to tell whether two copies are the same. */
const contents = ({ name, optional, items }: Session) =>
  JSON.stringify([
    name.trim(),
    optional,
    items.map((i) => [i.id, i.exerciseId, i.sets, i.repsMin, i.repsMax, i.restSeconds]),
  ]);

/**
 * Reads whether the doubtful save of this entry arrived, before anything else is sent: sending
 * it again could write what has been undone since. Answers what is stored when it did, and moves
 * the draft on top of it; answers nothing when the draft can be sent as it is.
 */
async function reconcile(api: GymApi, entry: Entry, doubt: Session) {
  const stored = (await api.load()).sessions.find((session) => session.id === doubt.id);
  // Gone: the save that follows is told so.
  if (!stored) return;
  if (contents(stored) === contents(doubt)) {
    entry.unconfirmed = undefined;
    entry.draft = { ...entry.draft, revision: stored.revision };
    return stored;
  }
  // Neither what was sent nor what it was sent over: it was changed elsewhere.
  if (stored.revision !== entry.draft.revision) throw { code: 'P0001', message: 'conflict' } satisfies ApiError;
}

export type SessionDrafts = ReturnType<typeof createSessionDrafts>;

/**
 * The edited sessions of one account, apart from any screen. One request at a time per
 * session; meanwhile only the last change is remembered, and it goes when that one ends.
 * After a failure the draft stays, and nothing is sent until asked: a change or a retry.
 * After a conflict, only a choice between the two versions.
 */
export function createSessionDrafts(
  run: (change: (api: GymApi) => Promise<void>) => Promise<Result>,
  changed: () => void,
) {
  const entries = new Map<string, Entry>();
  /** The highest revision of each session that was read or that a save returned. */
  const known = new Map<string, number>();
  const learn = (id: string, revision: number) => known.set(id, Math.max(revision, known.get(id) ?? 0));
  /** Names of the sessions whose changes were dropped with them, until the user has read it. */
  let dropped: string[] = [];

  async function send(id: string, entry: Entry) {
    entry.sending = true;
    entry.message = '';
    entry.conflict = false;
    changed();
    for (;;) {
      let sent = entry.draft;
      let revision = 0;
      /** What the server answered; nothing when the request never went. */
      let refusal: unknown;
      const result = await run(async (api) => {
        try {
          const arrived = entry.unconfirmed && (await reconcile(api, entry, entry.unconfirmed));
          // The newest there is by now.
          sent = entry.draft;
          if (arrived && contents(arrived) === contents(sent)) {
            revision = arrived.revision;
            return;
          }
          revision = await api.saveSession(sent).catch((error: unknown) => {
            if (mayHaveArrived(error)) entry.unconfirmed = sent;
            throw error;
          });
        } catch (error) {
          refusal = error;
          throw error;
        }
      });
      if (result.ok) learn(id, revision);
      if (entries.get(id) !== entry) return;
      if (result.ok) {
        entry.unconfirmed = undefined;
        // What was saved is on screen already, so without the entry nothing goes back.
        if (entry.draft === sent) {
          entries.delete(id);
          break;
        }
        // The next one goes on top of this one.
        entry.draft = { ...entry.draft, revision };
        continue;
      }
      entry.failed = true;
      if (isConflict(refusal)) {
        entry.conflict = true;
        // The choice starts from what is stored.
        entry.unconfirmed = undefined;
      } else entry.message = refusal ? draftErrorMessage(refusal) : result.message;
      break;
    }
    entry.sending = false;
    changed();
  }

  return {
    get: (id: string): Readonly<Entry> | undefined => entries.get(id),
    change(next: Session) {
      let entry = entries.get(next.id);
      // A new draft starts from the highest revision known, which the screen may not show yet.
      // After that, whatever is read, the changes stay on the revision they were made on.
      const revision = entry ? entry.draft.revision : Math.max(next.revision, known.get(next.id) ?? 0);
      entry ??= { draft: next, sending: false, message: '', conflict: false, failed: false };
      entry.draft = { ...next, revision };
      entries.set(next.id, entry);
      if (entry.sending || entry.conflict) changed();
      else void send(next.id, entry);
    },
    retry(id: string) {
      const entry = entries.get(id);
      if (entry && !entry.sending && !entry.conflict) void send(id, entry);
    },
    /** After a conflict: saves the draft over the version read since. */
    keepMine(id: string) {
      const entry = entries.get(id);
      if (!entry?.conflict) return;
      entry.draft = { ...entry.draft, revision: known.get(id) ?? entry.draft.revision };
      void send(id, entry);
    },
    /** Every session with changes that are not known to be saved. */
    unsaved: (): Readonly<Entry>[] => [...entries.values()],
    /** Drops its changes: the user's choice, or because it is being archived here. */
    forget(id: string) {
      if (entries.delete(id)) changed();
    },
    /**
     * Takes note of the sessions just read, and drops what failed to save for a session that is
     * no longer among them.
     */
    settle(existing: Session[]) {
      for (const session of existing) learn(session.id, session.revision);
      for (const [id, entry] of entries) {
        if (entry.sending || existing.some((session) => session.id === id)) continue;
        entries.delete(id);
        dropped = [...dropped, entry.draft.name];
        changed();
      }
    },
    dropped: () => dropped,
    dismissDropped() {
      dropped = [];
      changed();
    },
  };
}

export type SaveStatus = 'saved' | 'saving' | 'failed' | 'conflict';

/** A session to edit: changes show at once and are saved behind. */
export function useSessionDraft(session: Session): {
  draft: Session;
  change(next: Session): void;
  status: SaveStatus;
  /** Whether anything was pending while on screen, to tell "saved" from "untouched". */
  touched: boolean;
  message: string;
  retry(): void;
  /** The two ways out of a conflict. */
  keepMine(): void;
  discard(): void;
} {
  const { drafts } = useGym();
  const entry = drafts.get(session.id);
  const touched = useRef(false);
  if (entry) touched.current = true;

  return {
    draft: entry?.draft ?? session,
    change: drafts.change,
    status: !entry ? 'saved' : entry.sending ? 'saving' : entry.conflict ? 'conflict' : 'failed',
    touched: touched.current,
    message: entry?.message ?? '',
    retry: () => drafts.retry(session.id),
    keepMine: () => drafts.keepMine(session.id),
    discard: () => {
      // Nothing of the user's was saved, so it must not say so.
      touched.current = false;
      drafts.forget(session.id);
    },
  };
}
