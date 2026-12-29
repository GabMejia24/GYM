import { ActivityScreen } from '@/screens/ActivityScreen';
import { HistoryScreen, WorkoutScreen } from '@/screens/HistoryScreen';
import { ProgressScreen } from '@/screens/ProgressScreen';
import { useCallback, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import type { AuthLink } from '@/auth/authLink';
import { AuthProvider, type Client, useAuth } from '@/auth/AuthProvider';
import { NewPasswordScreen } from '@/auth/NewPasswordScreen';
import { createSafeStorage, createSessionGuard, type SessionGuard } from '@/auth/sessionGuard';
import { SignInScreen } from '@/auth/SignInScreen';
import { authStorageKey } from '@/auth/storageKey';
import type { DataClient } from '@/gym/api';
import { GymProvider } from '@/gym/GymProvider';
import type { Config } from '@/lib/config';
import { CardioScreen } from '@/screens/CardioScreen';
import { FinishScreen } from '@/screens/FinishScreen';
import { RoutineScreen } from '@/screens/RoutineScreen';
import { SessionScreen } from '@/screens/SessionScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { SetupScreen } from '@/screens/SetupScreen';
import { TodayScreen } from '@/screens/TodayScreen';
import { TrainScreen } from '@/screens/TrainScreen';
import { Shell } from '@/shell/Shell';
import { TrainingProvider } from '@/training/TrainingProvider';

export type AppProps = {
  config: Config;
  client?: Client & DataClient;
  link?: AuthLink;
  allowSignup?: boolean;
  sessions?: SessionGuard;
};

export function App({ config, client, ...props }: AppProps) {
  if (!config.ok) return <SetupScreen missing={config.missing} />;
  if (!client) throw new Error('A configured app needs a client');

  return <ConnectedApp url={config.url} client={client} {...props} />;
}

type ConnectedProps = Omit<AppProps, 'config' | 'client'> & { url: string; client: Client & DataClient };

function ConnectedApp({ url, client, link, sessions, allowSignup = false }: ConnectedProps) {
  const [guard] = useState(() => sessions ?? createSessionGuard(createSafeStorage(), authStorageKey(url)));

  return (
    <AuthProvider client={client} recoveryLink={link?.recovery} failedLink={link?.error} sessions={guard}>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <Screens client={client} allowSignup={allowSignup} />
      </BrowserRouter>
    </AuthProvider>
  );
}

function Screens({ client, allowSignup }: { client: Client & DataClient; allowSignup: boolean }) {
  const { status, userId } = useAuth();
  /** Whether requests would go out as this account right now. */
  const signedIn = useCallback(async () => {
    try {
      const { data } = await client.auth.getSession();
      return data.session?.user.id === userId;
    } catch {
      return false;
    }
  }, [client, userId]);

  if (status === 'loading') {
    return (
      <main className="loading">
        <p role="status">Cargando</p>
      </main>
    );
  }
  if (status === 'signedOut') return <SignInScreen allowSignup={allowSignup} />;
  if (status === 'recovering') return <NewPasswordScreen key={userId} />;

  // Keyed by account, so nothing of one person's reaches the next.
  return (
    <GymProvider key={userId} userId={userId!} client={client} signedIn={signedIn}>
      <TrainingProvider>
        <Routes>
          {/* Full screen, without the tabs. */}
          <Route path="/entrenar" element={<TrainScreen />} />
          <Route path="/entrenar/terminar" element={<FinishScreen />} />
          <Route element={<Shell />}>
            <Route path="/" element={<TodayScreen />} />
            <Route path="/cardio/historial" element={<ActivityScreen />} />
            <Route path="/cardio" element={<CardioScreen />} />
            <Route path="/progreso" element={<ProgressScreen />} />
            <Route path="/progreso/entrenos" element={<HistoryScreen />} />
            <Route path="/progreso/entrenos/:id" element={<WorkoutScreen />} />
            <Route path="/rutina" element={<RoutineScreen />} />
            <Route path="/rutina/:sessionId" element={<SessionScreen />} />
            <Route path="/ajustes" element={<SettingsScreen />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </TrainingProvider>
    </GymProvider>
  );
}
