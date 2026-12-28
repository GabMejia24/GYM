/** The app served before at this address named its caches like this. */
const OLD = 'gym-';

/**
 * Deletes the caches the old app left on the device. Only those: other sites of the origin
 * share the cache storage. A failure changes nothing for this app, so it is ignored.
 */
export async function dropOldCaches(storage?: Pick<CacheStorage, 'keys' | 'delete'>): Promise<void> {
  try {
    const caches = storage ?? globalThis.caches;
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(OLD)).map((name) => caches.delete(name)));
  } catch {
    // Not available, such as outside a secure context.
  }
}
