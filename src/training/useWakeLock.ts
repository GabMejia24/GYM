import { useEffect } from 'react';

/** Keeps the screen on while the caller is shown; silently does nothing where the phone does not allow it. */
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let left = false;

    async function ask() {
      // The browser releases it by itself when the app goes out of sight.
      if (asking || (lock && !lock.released) || document.visibilityState !== 'visible') return;
      asking = true;
      try {
        const got = await navigator.wakeLock?.request('screen');
        if (left) await got?.release();
        else lock = got ?? null;
      } catch {
        // Refused, such as on a low battery.
      }
      asking = false;
    }

    void ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      left = true;
      document.removeEventListener('visibilitychange', ask);
      lock?.release().catch(() => {});
    };
  }, []);
}
