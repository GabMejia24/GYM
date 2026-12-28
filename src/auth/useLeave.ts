import { useNavigate } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';

/** Signs out of this device, going to Hoy first so the next sign in starts there. */
export function useLeave() {
  const { signOut } = useAuth();
  const navigate = useNavigate();

  return async () => {
    await navigate('/', { replace: true });
    signOut();
  };
}
