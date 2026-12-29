import { act, render } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AuthProvider } from '@/auth/AuthProvider';
import { createSafeStorage, createSessionGuard } from '@/auth/sessionGuard';
import { GymProvider, useGym } from '@/gym/GymProvider';
import { TrainingProvider, useTraining } from '@/training/TrainingProvider';
import { createFakeAuth, session } from '@/test/fakeAuth';
import type { createFakeRest } from '@/test/fakeRest';

type Rest = ReturnType<typeof createFakeRest>;

/**
 * The providers of a signed-in account, with no screens: the test calls `training` itself. Each call
 * stands for one copy of the app; two of them at once are two tabs.
 */
export function openApp(rest: Rest, { signedIn = async () => true }: { signedIn?: () => Promise<boolean> } = {}) {
  const auth = createFakeAuth(session);
  const sessions = createSessionGuard(createSafeStorage(), 'test-auth');
  let training: ReturnType<typeof useTraining> | undefined;
  let gym: ReturnType<typeof useGym> | undefined;
  function Probe() {
    training = useTraining();
    gym = useGym();
    return null;
  }
  const view = render(
    <AuthProvider client={auth.client} sessions={sessions}>
      <MemoryRouter>
        <GymProvider userId="user-a" client={rest.client} signedIn={signedIn}>
          <TrainingProvider>
            <Probe />
          </TrainingProvider>
        </GymProvider>
      </MemoryRouter>
    </AuthProvider>,
  );

  return {
    close: view.unmount,
    get training() {
      return training!;
    },
    get gym() {
      return gym!;
    },
    /** Waits for the providers to have something to show. */
    ready: () => vi.waitFor(() => expect(training).toBeDefined()),
    /** A call on `training`, with what it brings about. */
    async do(change: (t: ReturnType<typeof useTraining>) => void) {
      await act(async () => change(training!));
    },
  };
}

/** The connection of the device and of the server, as one. */
export async function setOnline(rest: Rest, online: boolean) {
  rest.network(online);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  await act(async () => void window.dispatchEvent(new Event(online ? 'online' : 'offline')));
}

export const comeBack = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));
