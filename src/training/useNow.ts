import { useEffect, useState } from 'react';

/** The time of the device, read again every so often (a minute unless said) and on coming back to the app. */
export function useNow(every = 60_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, every);
    document.addEventListener('visibilitychange', tick);
    // What passed before this was listening would go unheard.
    tick();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [every]);
  return now;
}
