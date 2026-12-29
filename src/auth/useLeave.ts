import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { clearAccount } from '@/offline/dataCache';

/**
 * Signs out of this device, going to Hoy first so the next sign in starts there. The copy of the account's
 * data goes; what is not sent yet stays for it. Use it through `LeaveButton`, which asks first.
 */
export function useLeave() {
  const { signOut, userId } = useAuth();
  const navigate = useNavigate();

  return async () => {
    await navigate('/', { replace: true });
    // The account's screens go first: a reading that arrives later is not copied again.
    flushSync(signOut);
    if (userId) clearAccount(userId);
  };
}
