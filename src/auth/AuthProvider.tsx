import type { AuthChangeEvent, Session, SupabaseClient } from '@supabase/supabase-js';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CONFIRM_EMAIL, isOffline, newPasswordMessage, NOT_CHANGED, OFFLINE, RESET_SENT, signInMessage, signUpMessage } from '@/auth/messages';
import type { SessionGuard } from '@/auth/sessionGuard';
import { appUrl } from '@/lib/appUrl';

export type AuthClient = Pick<
  SupabaseClient['auth'],
  | 'initialize'
  | 'onAuthStateChange'
  | 'signInWithPassword'
  | 'signUp'
  | 'signOut'
  | 'resetPasswordForEmail'
  | 'getSession'
  | 'admin'
>;

export type AuthStatus = 'loading' | 'signedOut' | 'recovering' | 'signedIn';
export type Outcome = { ok: true; notice?: string } | { ok: false; message: string };

type Auth = {
  status: AuthStatus;
  signIn: (email: string, password: string) => Promise<Outcome>;
  signUp: (email: string, password: string) => Promise<Outcome>;
  signOut: () => void;
  requestReset: (email: string) => Promise<Outcome>;
  /** Changes the password only if `userId` is still the open account. */
  setNewPassword: (password: string, userId: string) => Promise<Outcome>;
  /** Who the current status belongs to. */
  userId: string | undefined;
  linkError: boolean;
  /** Another account took over before the new password was saved. */
  accountChanged: boolean;
  dismissNotices: () => void;
};

const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth needs an AuthProvider');
  return auth;
}

/** `userId` is who the current status belongs to. */
type State = { status: AuthStatus; userId?: string };

function nextState(previous: State, event: AuthChangeEvent, session: Session | null, fromRecoveryLink: boolean): State {
  if (!session) return { status: 'signedOut' };
  const userId = session.user.id;
  if (event === 'PASSWORD_RECOVERY') return { status: 'recovering', userId };
  if (event === 'USER_UPDATED') return { status: 'signedIn', userId };
  // Token refreshes and tab focus must not skip the new password screen,
  // but another account must never inherit it.
  const recovering = fromRecoveryLink || (previous.status === 'recovering' && previous.userId === userId);
  return { status: recovering ? 'recovering' : 'signedIn', userId };
}

/** Turns both returned and thrown errors into a message, so no screen is left waiting. */
async function attempt(
  call: () => Promise<{ error: unknown }>,
  message: (error: unknown) => string,
): Promise<Outcome> {
  try {
    const { error } = await call();
    return error ? { ok: false, message: message(error) } : { ok: true };
  } catch (error) {
    return { ok: false, message: message(error) };
  }
}

export type Client = {
  auth: AuthClient;
  /** Changes the password of that session's account and no other. */
  updatePassword: (session: Session, password: string) => Promise<{ error: unknown }>;
};

type Props = {
  client: Client;
  recoveryLink?: boolean;
  failedLink?: boolean;
  sessions: SessionGuard;
  children: ReactNode;
};

export function AuthProvider({ client, recoveryLink = false, failedLink = false, sessions, children }: Props) {
  const [state, setState] = useState<State>(() => {
    // Refreshing an expired access takes a network and, without one, a long time to fail:
    // the account on this device is shown at once, and the client's answer corrects it.
    const kept = recoveryLink ? null : sessions.kept();
    return kept && (kept.expired || !navigator.onLine)
      ? { status: 'signedIn', userId: kept.userId }
      : { status: 'loading' };
  });
  const { status } = state;
  // Read by the actions, which outlive a render.
  const stateRef = useRef(state);
  stateRef.current = state;
  const [linkError, setLinkError] = useState(failedLink);
  const [accountChanged, setAccountChanged] = useState(false);

  useEffect(() => {
    let active = true;
    let pendingRecovery = false;
    let unsubscribe = () => {};

    const listen = () => {
      const { data } = client.auth.onAuthStateChange((event, session) => {
        // A session that is being signed out must not bring the app back.
        if (session && sessions.isSignedOut(session)) return;
        // Unable to refresh, the client reports no session although it keeps it stored.
        const kept = !session && event !== 'SIGNED_OUT' ? sessions.kept() : null;
        if (kept) {
          setState((previous) =>
            previous.userId === kept.userId ? previous : { status: 'signedIn', userId: kept.userId },
          );
          return;
        }
        const before = stateRef.current;
        const takenOver = before.status === 'recovering' && session !== null && session.user.id !== before.userId;
        if (takenOver && event !== 'PASSWORD_RECOVERY') setAccountChanged(true);
        const fromLink = pendingRecovery;
        if (session) pendingRecovery = false;
        setState((previous) => nextState(previous, event, session, fromLink));
      });
      unsubscribe = () => data.subscription.unsubscribe();
    };

    if (!recoveryLink) {
      listen();
    } else {
      // Wait to know whether the link worked; an older session must not be mistaken for it.
      const start = (failed: boolean) => {
        if (!active) return;
        if (failed) setLinkError(true);
        else pendingRecovery = true;
        listen();
      };
      client.auth.initialize().then(
        ({ error }) => start(error !== null),
        () => start(true),
      );
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, [client, sessions, recoveryLink]);

  const actions = useMemo(
    () => ({
      async signIn(email: string, password: string) {
        setAccountChanged(false);
        const outcome = await attempt(() => client.auth.signInWithPassword({ email, password }), signInMessage);
        if (outcome.ok) setLinkError(false);
        return outcome;
      },
      async signUp(email: string, password: string): Promise<Outcome> {
        let confirmed = false;
        const outcome = await attempt(async () => {
          const { data, error } = await client.auth.signUp({
            email,
            password,
            options: { emailRedirectTo: appUrl() },
          });
          confirmed = data.session !== null;
          return { error };
        }, signUpMessage);
        return outcome.ok && !confirmed ? { ok: true, notice: CONFIRM_EMAIL } : outcome;
      },
      signOut() {
        // Leave at once: the server call may fail or hang without a connection.
        // Local scope drops this device's session first and keeps the other devices signed in.
        const token = sessions.beginSignOut();
        setState({ status: 'signedOut' });
        setLinkError(false);
        setAccountChanged(false);
        // With nothing stored, the client has no token to revoke, so do it here.
        if (token) client.auth.admin.signOut(token, 'local').catch(() => {});
        client.auth.signOut({ scope: 'local' }).then(sessions.completeSignOut, () => {});
      },
      async requestReset(email: string): Promise<Outcome> {
        const outcome = await attempt(
          () => client.auth.resetPasswordForEmail(email, { redirectTo: appUrl() }),
          (error) => (isOffline(error) ? OFFLINE : RESET_SENT),
        );
        // Any other failure answers like success, so it never reveals whether the account exists.
        if (!outcome.ok && outcome.message === OFFLINE) return outcome;
        return { ok: true, notice: RESET_SENT };
      },
      async setNewPassword(password: string, userId: string): Promise<Outcome> {
        // Check the link's account is still the one stored, then change exactly that one.
        let session: Session;
        try {
          const { data, error } = await client.auth.getSession();
          if (error) return { ok: false, message: newPasswordMessage(error) };
          if (!data.session) return { ok: false, message: newPasswordMessage({ name: 'AuthSessionMissingError' }) };
          session = data.session;
          const openId = session.user.id;
          if (openId !== userId) {
            // Leave this form, unless a newer recovery has already replaced it.
            const current = stateRef.current;
            if (current.status === 'recovering' && current.userId === userId) {
              setState({ status: 'signedIn', userId: openId });
              setAccountChanged(true);
            }
            return { ok: false, message: NOT_CHANGED };
          }
        } catch (error) {
          return { ok: false, message: newPasswordMessage(error) };
        }
        const outcome = await attempt(() => client.updatePassword(session, password), newPasswordMessage);
        // The shared client was not involved, so it announces nothing.
        const current = stateRef.current;
        if (outcome.ok && current.status === 'recovering' && current.userId === userId) {
          setState({ status: 'signedIn', userId });
        }
        return outcome;
      },
      dismissNotices: () => {
        setLinkError(false);
        setAccountChanged(false);
      },
    }),
    [client, sessions],
  );

  const value = useMemo(
    () => ({ status, userId: state.userId, linkError, accountChanged, ...actions }),
    [status, state.userId, linkError, accountChanged, actions],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
