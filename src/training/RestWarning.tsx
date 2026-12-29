import { useEffect } from 'react';
import { prepareSound, resumeSound, unlockSound } from '@/training/restAlarm';
import { useRestOver } from '@/training/useRest';

/**
 * Warns of the end of a rest on whatever screen is shown, while a workout is open. There is one, so it is
 * said once.
 */
export function RestWarning() {
  const { over } = useRestOver();

  useEffect(() => {
    // After the first paint, which this would hold back.
    let timer: number | undefined;
    const frame = requestAnimationFrame(() => (timer = window.setTimeout(prepareSound)));
    const shown = () => {
      if (document.visibilityState === 'visible') resumeSound();
    };
    // Any tap lets the end of a rest be heard.
    document.addEventListener('click', unlockSound, true);
    document.addEventListener('visibilitychange', shown);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      document.removeEventListener('click', unlockSound, true);
      document.removeEventListener('visibilitychange', shown);
    };
  }, []);

  return (
    <p className="sr" role="status">
      {over ? 'Descanso terminado.' : ''}
    </p>
  );
}
