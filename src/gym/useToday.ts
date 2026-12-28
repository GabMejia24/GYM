import { useEffect, useState } from 'react';

/** Today by the device's clock. It changes at local midnight and on coming back to the app. */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());

  useEffect(() => {
    let timer: number | undefined;
    const check = () => {
      const now = new Date();
      setToday((previous) => (previous.toDateString() === now.toDateString() ? previous : now));
      // To the next midnight by the calendar: a day with a clock change is not 24 hours long.
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      window.clearTimeout(timer);
      timer = window.setTimeout(check, midnight.getTime() - now.getTime());
    };
    check();
    // A phone holds back the timers of an app that is out of sight.
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);

  return today;
}
