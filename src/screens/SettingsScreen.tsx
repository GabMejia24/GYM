import { useEffect, useRef, useState } from 'react';
import { useLeave } from '@/auth/useLeave';
import { ErrorText, Options, Stepper } from '@/gym/fields';
import { useGym } from '@/gym/GymProvider';
import { formatRest } from '@/gym/labels';
import { MAX_REST, REST_STEP, stepped } from '@/gym/plan';
import { LeaveSheet } from '@/gym/sheets/LeaveSheet';
import { Screen } from '@/screens/Screen';

export function SettingsScreen() {
  const leave = useLeave();
  const { drafts, settings, settingsDraft } = useGym();
  const [asking, setAsking] = useState(false);
  // A message shown here has been seen: it does not follow to other screens.
  const onScreen = useRef(false);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
      // Later, to tell leaving from React mounting the effects twice.
      queueMicrotask(() => {
        if (!onScreen.current && settingsDraft.message()) settingsDraft.dismiss();
      });
    };
  }, [settingsDraft]);
  const { unit, restSeconds: rest } = settings;

  const setRest = (direction: 1 | -1) =>
    settingsDraft.change({ ...settings, restSeconds: stepped(rest, REST_STEP, direction, 0, MAX_REST) });

  return (
    <Screen title="Ajustes">
      <div className="stack">
        <div className="card stack">
          <Options
            label="Unidad de peso"
            options={[
              { value: 'lb', label: 'Libras' },
              { value: 'kg', label: 'Kilos' },
            ]}
            value={unit}
            onChange={(next) => next !== unit && settingsDraft.change({ ...settings, unit: next })}
          />
          <p className="muted">Tus pesos anotados no cambian, solo cómo se muestran.</p>
        </div>
        <div className="card setting">
          <span aria-hidden="true">Descanso habitual</span>
          <Stepper
            label="Descanso habitual"
            noun="descanso"
            text={formatRest(rest)}
            atMin={rest <= 0}
            atMax={rest >= MAX_REST}
            onLess={() => setRest(-1)}
            onMore={() => setRest(1)}
          />
        </div>
        <ErrorText>{settingsDraft.message()}</ErrorText>
        <button
          className="button secondary large"
          type="button"
          onClick={() => (drafts.unsaved().length || settingsDraft.pending() ? setAsking(true) : void leave())}
        >
          Salir de la sesión
        </button>
      </div>
      {asking && <LeaveSheet onLeave={() => void leave()} onClose={() => setAsking(false)} />}
    </Screen>
  );
}
