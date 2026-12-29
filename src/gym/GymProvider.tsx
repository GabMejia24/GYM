import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LeaveButton } from '@/auth/LeaveButton';
import { createGymApi, type DataClient, type GymApi } from '@/gym/api';
import {
  errorMessage,
  LOAD_FAILED,
  NEEDS_CONNECTION,
  NEEDS_FIRST_CONNECTION,
  noConnection,
  ranOutOfTime,
  REFRESH_FAILED,
  SAVED_NOT_REFRESHED,
} from '@/gym/messages';
import { type Patch, withPatches } from '@/gym/patch';
import { createSettingsDraft, type SettingsDraft } from '@/gym/settingsDraft';
import type { GymData, Result } from '@/gym/types';
import { createSessionDrafts, type SessionDrafts } from '@/gym/useSessionDraft';
import { setUnsaved } from '@/lib/unsaved';
import { loadData, saveData } from '@/offline/dataCache';
import { dropSheets } from '@/ui/motion';

type State =
  | { status: 'loading' }
  | { status: 'failed'; offline: boolean }
  /**
   * `readAt` is the number of the reading `data` came from, 0 for the copy on the phone. `notice` says
   * why what is shown may be old; empty when it is not. `offline`: it is the copy, for lack of a connection.
   */
  | { status: 'ready'; data: GymData; readAt: number; notice: string; offline: boolean };

/** `sessions` and `settings` show the edits still being saved. */
type Gym = GymData & {
  drafts: SessionDrafts;
  settingsDraft: SettingsDraft;
  /** The last read failed, so what is shown may be old. */
  stale: boolean;
  /** What is shown is the copy kept on the phone, and there is no connection to read a newer one. */
  offline: boolean;
  /** The number of the reading the data came from; 0 is the copy kept on the phone. */
  readAt: number;
  reload: () => Promise<void>;
  /** Saves a change, shows it and reads again. It never throws. */
  run: (change: (api: GymApi) => Promise<void>) => Promise<Result>;
};

/** What sending this account's documents needs. */
type Account = {
  userId: string;
  api: GymApi;
  /** Whether a request would reach the server, as this account, right now. */
  ready: () => Promise<boolean>;
  /** How many readings have started: one with a higher `readAt` started after this was asked. */
  readsStarted: () => number;
};

const NO_SESSION = 'no session';
/** How often to read again while what is shown is behind. */
const REREAD_MS = 60_000;

const GymContext = createContext<(Gym & { notice: string; account: Account }) | null>(null);

function useProvided() {
  const value = useContext(GymContext);
  if (!value) throw new Error('useGym needs a GymProvider');
  return value;
}

/** The data of the account. Only reachable once it has been read. */
export const useGym = (): Gym => useProvided();

export const useAccount = (): Account => useProvided().account;

/** What to tell the user when the data is stale. */
export const useStaleNotice = () => useProvided().notice;

type Props = {
  userId: string;
  client: DataClient;
  /** Whether requests would go out as this account right now. */
  signedIn: () => Promise<boolean>;
  children: ReactNode;
};

/**
 * Holds one account's data: give it a `key` per account, so nothing carries over. Its children
 * appear after the first load, so no change can be sent before the account has been started.
 */
export function GymProvider({ userId, client, signedIn, children }: Props) {
  const alive = useRef(true);
  const [api] = useState(() => createGymApi(client, () => alive.current));
  // With a copy of an earlier reading it shows at once, and the reading of now comes behind.
  const [state, setState] = useState<State>(() => {
    const copy = loadData(userId);
    return copy
      ? { status: 'ready', data: copy.data, readAt: 0, notice: '', offline: !navigator.onLine }
      : { status: 'loading' };
  });
  const sequence = useRef(0);
  const latest = useRef<Promise<void>>(Promise.resolve());
  /** A change was saved and nothing read after it has arrived. */
  const unread = useRef(false);
  /** Nothing was read, or what is shown may be old: worth reading when the network returns. */
  const behind = useRef(false);
  behind.current =
    state.status === 'failed' || (state.status === 'ready' && (state.notice !== '' || state.readAt === 0));

  // Signing out or changing account takes this down, and with it whatever its sheets showed. At once, so
  // that nothing still on its way is sent or copied after that.
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      dropSheets();
    };
  }, []);

  /** Reads everything. Only the newest read counts: an older one ends with the newest. */
  const read = useCallback(() => {
    const own = ++sequence.current;
    const fetchAll = async () => {
      // Without a usable session the request would go out as nobody. Offline, asking for the
      // session can take as long as the client keeps trying to refresh it.
      if (!navigator.onLine) throw new Error('offline');
      if (!(await signedIn())) throw new Error(NO_SESSION);
      return api.load();
    };
    const outcome: Promise<void> = fetchAll().then(
      (data) => {
        if (own !== sequence.current) return latest.current;
        unread.current = false;
        // Not once signed out: that removes the copy.
        if (alive.current) saveData(userId, data);
        setState({ status: 'ready', data, readAt: own, notice: '', offline: false });
      },
      (error: unknown) => {
        if (own !== sequence.current) return latest.current;
        const unreached = noConnection(error);
        // With a copy on screen, a session that cannot be refreshed is one more way of having no connection.
        const offline = unreached || (error as Error).message === NO_SESSION;
        setState((previous) => {
          if (previous.status !== 'ready') return { status: 'failed', offline: unreached };
          // Without a connection the copy is all there can be, and nothing is wrong with that.
          if (offline && previous.readAt === 0 && !unread.current) return { ...previous, notice: '', offline };
          return { ...previous, notice: unread.current ? SAVED_NOT_REFRESHED : REFRESH_FAILED, offline: false };
        });
      },
    );
    latest.current = outcome;
    return outcome;
  }, [api, signedIn, userId]);

  const reload = useCallback(async () => {
    setState((previous) => (previous.status === 'failed' ? { status: 'loading' } : previous));
    await read();
  }, [read]);

  const run = useCallback(
    async (change: (api: GymApi) => Promise<void>): Promise<Result> => {
      // Said at once, with what was typed left in place.
      if (!navigator.onLine || !(await signedIn())) return { ok: false, message: NEEDS_CONNECTION };
      const done: Patch[] = [];
      const show = () =>
        setState((previous) =>
          previous.status === 'ready' ? { ...previous, data: done.reduce((data, patch) => patch(data), previous.data) } : previous,
        );
      try {
        await change(withPatches(api, done));
      } catch (error) {
        show();
        // The screen may be what is wrong, or the change may have arrived after all.
        const reread = read();
        // After a time limit a second wait, maybe as long, would only keep the form locked.
        if (!ranOutOfTime(error)) await reread;
        return { ok: false, message: errorMessage(error) };
      }
      show();
      unread.current = true;
      // Not awaited: what was saved is already on screen.
      void read();
      return { ok: true };
    },
    [api, read, signedIn],
  );

  useEffect(() => {
    void read();
    const reconnected = () => {
      if (behind.current) void reload();
    };
    // What another device changed meanwhile.
    const shownAgain = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    window.addEventListener('online', reconnected);
    document.addEventListener('visibilitychange', shownAgain);
    return () => {
      window.removeEventListener('online', reconnected);
      document.removeEventListener('visibilitychange', shownAgain);
    };
  }, [read, reload]);

  // The one reading made on reconnecting may fail, such as before the session is refreshed.
  const outdated = state.status === 'ready' && (state.notice !== '' || state.readAt === 0);
  useEffect(() => {
    if (!outdated) return;
    const timer = window.setInterval(() => void reload(), REREAD_MS);
    return () => window.clearInterval(timer);
  }, [outdated, reload]);

  // Kept here, so that leaving a screen never drops what is still being saved.
  const [draftChanges, setDraftChanges] = useState(0);
  const [{ drafts, settingsDraft }] = useState(() => {
    const changed = () => setDraftChanges((count) => count + 1);
    return { drafts: createSessionDrafts(run, changed), settingsDraft: createSettingsDraft(run, changed) };
  });

  // Only what a later read no longer has: after a failed save, the data is read again.
  useEffect(() => {
    if (state.status === 'ready') drafts.settle(state.data.sessions);
  }, [state, drafts, draftChanges]);

  // Drafts are only in memory: the browser asks before the page goes, also to update the app.
  const waiting = drafts.unsaved();
  const unsaved = waiting.some((entry) => entry.failed)
    ? 'failed'
    : waiting.length || settingsDraft.pending()
      ? 'saving'
      : 'none';
  useEffect(() => {
    if (unsaved === 'none') return;
    setUnsaved(unsaved);
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => {
      setUnsaved('none');
      window.removeEventListener('beforeunload', ask);
    };
  }, [unsaved]);

  const account = useMemo(
    (): Account => ({
      userId,
      api,
      ready: async () => alive.current && navigator.onLine && (await signedIn()) && alive.current,
      readsStarted: () => sequence.current,
    }),
    [userId, api, signedIn],
  );

  const value = useMemo(
    () =>
      state.status === 'ready'
        ? {
            ...state.data,
            sessions: state.data.sessions.map((session) => drafts.get(session.id)?.draft ?? session),
            settings: settingsDraft.pending() ?? state.data.settings,
            drafts,
            settingsDraft,
            stale: state.notice !== '',
            notice: state.notice,
            offline: state.offline,
            readAt: state.readAt,
            account,
            reload,
            run,
          }
        : null,
    // The drafts change in place; the count says when.
    [state, account, reload, run, drafts, settingsDraft, draftChanges],
  );

  if (value) return <GymContext value={value}>{children}</GymContext>;
  return (
    <main className="loading">
      {state.status === 'loading' ? (
        <p role="status">Cargando</p>
      ) : (
        <>
          <p role="alert">{state.offline ? NEEDS_FIRST_CONNECTION : LOAD_FAILED}</p>
          <button className="button" type="button" onClick={() => void reload()}>
            Volver a intentar
          </button>
          {/* Whatever keeps the data from loading must not keep the user in. */}
          <LeaveButton className="button secondary" />
        </>
      )}
    </main>
  );
}
