export type Config = { ok: true; url: string; key: string } | { ok: false; missing: string[] };

function isHttpUrl(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function readConfig(env: Record<string, unknown>): Config {
  const read = (name: string) => {
    const value = env[name];
    return typeof value === 'string' ? value.trim() : '';
  };
  const url = read('VITE_SUPABASE_URL');
  const key = read('VITE_SUPABASE_PUBLISHABLE_KEY');

  const missing: string[] = [];
  // A malformed address would make the client throw and leave a blank page.
  if (!isHttpUrl(url)) missing.push('VITE_SUPABASE_URL');
  if (!key) missing.push('VITE_SUPABASE_PUBLISHABLE_KEY');

  return missing.length > 0 ? { ok: false, missing } : { ok: true, url, key };
}
