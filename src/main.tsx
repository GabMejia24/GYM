import '@/styles/tokens.css';
import '@/styles/base.css';
import '@/styles/motion.css';
import '@/styles/routine.css';
import '@/styles/today.css';
import '@/styles/training.css';
import '@/styles/cardio.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/App';
import { consumeAuthLink } from '@/auth/authLink';
import { createSafeStorage, createSessionGuard } from '@/auth/sessionGuard';
import { authStorageKey } from '@/auth/storageKey';
import { readConfig } from '@/lib/config';
import { dropOldCaches } from '@/lib/oldCaches';
import { createSupabaseClient } from '@/lib/supabase';
import { ErrorBoundary } from '@/shell/ErrorBoundary';
import { UpdatePrompt } from '@/shell/UpdatePrompt';

void dropOldCaches();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

// Order matters: the client consumes the link as soon as it is created.
const link = consumeAuthLink(window);
// Named one by one: passing the whole env object would bundle every VITE_ variable.
const config = readConfig({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
});
const storage = createSafeStorage();
const sessions = config.ok ? createSessionGuard(storage, authStorageKey(config.url)) : undefined;
sessions?.finishInterruptedSignOut();
const client = config.ok ? createSupabaseClient(config.url, config.key, { storage }) : undefined;

createRoot(root).render(
  <>
    <UpdatePrompt />
    {/* The update notice stays outside: a newer version may be what fixes it. */}
    <ErrorBoundary>
      <StrictMode>
        <App
          config={config}
          client={client}
          link={link}
          sessions={sessions}
          allowSignup={import.meta.env.VITE_ALLOW_SIGNUP === 'true'}
        />
      </StrictMode>
    </ErrorBoundary>
  </>,
);
