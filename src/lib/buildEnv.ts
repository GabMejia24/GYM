/**
 * Stops a production build that would ship without a connection, or with a secret key inside.
 * Messages name the variable and never repeat its value.
 */
export function checkBuildEnv(env: Record<string, unknown>): void {
  const read = (name: string) => String(env[name] ?? '').trim();

  if (!read('VITE_SUPABASE_URL').startsWith('https://')) {
    throw new Error('VITE_SUPABASE_URL must be an https address.');
  }
  if (!read('VITE_SUPABASE_PUBLISHABLE_KEY').startsWith('sb_publishable_')) {
    throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_...).');
  }
  // Every VITE_ variable is public, so a secret must not be under any of them.
  for (const name of Object.keys(env)) {
    if (name.startsWith('VITE_') && read(name).startsWith('sb_secret_')) {
      throw new Error(`${name} holds a secret key. Remove it: VITE_ variables are public.`);
    }
  }
}
