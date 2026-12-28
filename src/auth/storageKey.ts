/**
 * Where the Supabase session is stored. Explicit, so it can be removed exactly, and
 * specific to the project and path: sites on one origin share localStorage.
 */
export function authStorageKey(url: string, base: string = import.meta.env.BASE_URL): string {
  const project = new URL(url).hostname.split('.')[0];
  return `entreno-auth:${project}:${base}`;
}
