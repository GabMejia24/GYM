import { useEffect, useRef, useState } from 'react';
import type { GymApi } from '@/gym/api';
import { useGym } from '@/gym/GymProvider';

/** One save at a time, with its message. `done` runs only while the form is still on screen. */
export function useSave() {
  const { run } = useGym();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A state update is too late to stop a second tap in the same frame.
  const locked = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function save(change: (api: GymApi) => Promise<void>, done?: () => void) {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError('');
    const result = await run(change);
    locked.current = false;
    if (!mounted.current) return result.ok;
    setBusy(false);
    if (result.ok) done?.();
    else setError(result.message);
    return result.ok;
  }

  return { busy, error, setError, save };
}
