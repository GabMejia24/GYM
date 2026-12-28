/** Where the app is served from, with a slash at both ends. Used by vite.config.ts. */
export function normalizeBase(value: string | undefined): string {
  const path = (value ?? '').trim().replace(/^\/+|\/+$/g, '');
  return path ? `/${path}/` : '/';
}
