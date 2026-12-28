export const OFFLINE = 'No hay conexión. Inténtalo de nuevo cuando vuelva.';
export const NOT_CHANGED = 'La contraseña no se cambió porque ahora hay otra cuenta abierta.';
export const BAD_LINK = 'El enlace no es válido o ya venció.';
export const RESET_SENT =
  'Si hay una cuenta con ese correo, te llegará un enlace para elegir una contraseña nueva.';
export const CONFIRM_EMAIL = 'Revisa tu correo para confirmar la cuenta.';

type Failure = { name?: string; code?: string; status?: number };

function asFailure(error: unknown): Failure {
  return typeof error === 'object' && error !== null ? (error as Failure) : {};
}

export function isOffline(error: unknown): boolean {
  const { name, status } = asFailure(error);
  // The same error class covers 5xx answers, which carry a status.
  return navigator.onLine === false || (name === 'AuthRetryableFetchError' && !status);
}

export function signInMessage(error: unknown): string {
  if (isOffline(error)) return OFFLINE;
  if (asFailure(error).code === 'invalid_credentials') return 'El correo o la contraseña no coinciden.';
  return 'No se pudo entrar. Inténtalo en unos minutos.';
}

export function signUpMessage(error: unknown): string {
  if (isOffline(error)) return OFFLINE;
  if (asFailure(error).code === 'weak_password') return 'Elige una contraseña más difícil de adivinar.';
  return 'No se pudo crear la cuenta. Inténtalo en unos minutos.';
}

export function newPasswordMessage(error: unknown): string {
  if (isOffline(error)) return OFFLINE;
  const { name, code } = asFailure(error);
  if (name === 'AuthSessionMissingError' || code === 'session_not_found' || code === 'session_expired') {
    return `${BAD_LINK} Toca «Cancelar» y pide uno nuevo.`;
  }
  if (code === 'same_password') return 'La contraseña nueva debe ser distinta de la anterior.';
  if (code === 'weak_password') return 'Elige una contraseña más difícil de adivinar.';
  return 'No se pudo guardar. Inténtalo en unos minutos.';
}
