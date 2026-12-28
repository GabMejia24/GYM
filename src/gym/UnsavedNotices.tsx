import { Link, useLocation } from 'react-router';
import { useGym } from '@/gym/GymProvider';
import { changedElsewhere } from '@/gym/messages';

/** Whatever pressing here does, the button goes with its notice. */
const toHeading = () => document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });

type Choice = [label: string, act: (id: string) => void];

/** What failed to save, for when the user is no longer on the screen that says it. */
export function UnsavedNotices() {
  const { drafts, settingsDraft } = useGym();
  const { pathname } = useLocation();
  const failed = drafts.unsaved().filter((e) => !e.sending && pathname !== `/rutina/${e.draft.id}`);
  const dropped = drafts.dropped();

  return (
    <>
      {settingsDraft.message() && pathname !== '/ajustes' && (
        <div className="card notice">
          <p className="name" role="alert">
            No se guardaron tus ajustes.
          </p>
          <div className="buttons">
            <button
              className="link"
              type="button"
              onClick={() => {
                toHeading();
                settingsDraft.dismiss();
              }}
            >
              Cerrar aviso
            </button>
            <Link className="link go" to="/ajustes">
              Ver ajustes
            </Link>
          </div>
        </div>
      )}
      {failed.map(({ draft, conflict }) => (
        <div key={draft.id} className="card notice">
          <p className="name" role="alert">
            {conflict ? changedElsewhere(draft.name) : `No se guardaron los cambios de ${draft.name}.`}
          </p>
          <div className="buttons">
            {(conflict
              ? ([
                  ['Usar mis cambios', drafts.keepMine],
                  ['Descartar los míos', drafts.forget],
                ] satisfies Choice[])
              : ([['Reintentar', drafts.retry]] satisfies Choice[])
            ).map(([label, act]) => (
              <button
                key={label}
                className="link"
                type="button"
                onClick={() => {
                  toHeading();
                  act(draft.id);
                }}
              >
                {label}
              </button>
            ))}
            <Link className="link go" to={`/rutina/${draft.id}`}>
              Ver sesión
            </Link>
          </div>
        </div>
      ))}
      {dropped.length > 0 && (
        <div className="card notice">
          <p className="name" role="alert">
            {dropped.map((name) => `${name} ya no existe. Se descartaron sus cambios.`).join(' ')}
          </p>
          <button
            className="link"
            type="button"
            onClick={() => {
              toHeading();
              drafts.dismissDropped();
            }}
          >
            Cerrar aviso
          </button>
        </div>
      )}
    </>
  );
}
