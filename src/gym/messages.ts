import type { ApiError } from '@/gym/api';
import { FULL_SESSION } from '@/gym/plan';

export const NEEDS_CONNECTION = 'Necesitas conexión para guardar cambios.';
export const LOAD_FAILED = 'No se pudieron cargar tus datos.';
export const NEEDS_FIRST_CONNECTION = 'Sin conexión. La primera vez necesitas conexión para cargar tus datos.';
export const REFRESH_FAILED = 'No se pudieron actualizar tus datos.';
export const SAVED_NOT_REFRESHED = 'Guardado, pero no se pudieron actualizar tus datos.';
const UNKNOWN_OUTCOME = 'No sabemos si se guardó. Revisa la pantalla antes de repetirlo.';
const REFUSED = 'No se pudo guardar. Inténtalo de nuevo en un momento.';
const MISSING = 'Falta algún dato. Revisa el formulario.';

const MESSAGES: Record<string, string> = {
  missing_value: MISSING,
  not_found: 'Eso ya no está. Revisa la pantalla e inténtalo otra vez.',
  too_many_items: FULL_SESSION,
  conflict: 'Cambió en otro dispositivo. Revisa la pantalla.',
  // The form says in which; this is for when its sessions were old.
  measure_in_use: 'Está en una sesión. Quítalo de ahí antes de cambiar la medida.',
  // The screens name the sessions before asking; this is for when theirs were old.
  exercise_in_use: 'Está en una sesión. Quítalo de ahí primero.',
};

const where = (sessions: string[]) => `Está en ${new Intl.ListFormat('es').format(sessions)}.`;
export const inUse = (sessions: string[]) => `${where(sessions)} Quítalo de ahí primero.`;
export const measureInUse = (sessions: string[]) => `${where(sessions)} Quítalo de ahí antes de cambiar la medida.`;

export const changedElsewhere = (name: string) => `${name} cambió en otro dispositivo.`;

/** Refused because the session is no longer at the revision the change was made on. */
export const isConflict = (error: unknown) => ((error ?? {}) as Partial<ApiError>).message === 'conflict';

export const isTakenName = (error: unknown) => ((error ?? {}) as Partial<ApiError>).code === '23505';

/** Why the edits of a session were not saved. Sending them again changes nothing twice. */
export function draftErrorMessage(error: unknown): string {
  if (((error ?? {}) as Partial<ApiError>).message === 'not_found') return 'Algo de esta sesión ya no está.';
  const message = errorMessage(error);
  return message === UNKNOWN_OUTCOME ? 'No sabemos si se guardó. Puedes reintentarlo sin riesgo.' : message;
}

/** Five characters: the database itself answered, so nothing was saved. */
const SQLSTATE = /^[0-9A-Z]{5}$/;

/** Whether a change that ended with this error may have been saved all the same. */
export const mayHaveArrived = (error: unknown) => !SQLSTATE.test(((error ?? {}) as Partial<ApiError>).code ?? '');

/** Whether a request was given up on after its time limit: the user has waited enough. */
export const ranOutOfTime = (error: unknown) =>
  ((error ?? {}) as Partial<ApiError>).message?.startsWith('AbortError') ?? false;

/** Whether a request failed for lack of a connection: nothing came back from the server. */
export const noConnection = (error: unknown) =>
  !navigator.onLine || /^(TypeError|AbortError|offline$)/.test(((error ?? {}) as Partial<ApiError>).message ?? '');

/** Why a change that was sent did not end well. The server's own words are never shown. */
export function errorMessage(error: unknown): string {
  const { code = '', message = '' } = (error ?? {}) as Partial<ApiError>;
  if (Object.hasOwn(MESSAGES, message)) return MESSAGES[message]!;
  if (code === '23502') return MISSING;
  // A repeated name; the database says which index refused it.
  if (code === '23505') {
    return message.includes('ent_sessions')
      ? 'Ya tienes una sesión con ese nombre.'
      : 'Ya tienes un ejercicio con ese nombre.';
  }
  // Anything else, such as a lost answer or a gateway's, may come after the change was saved.
  return SQLSTATE.test(code) ? REFUSED : UNKNOWN_OUTCOME;
}
