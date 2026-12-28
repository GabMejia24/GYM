export type AuthLink = { recovery: boolean; error: boolean };

/**
 * Reads what an email link left in the address. Call it before creating the client,
 * which consumes a valid link. A failed link is removed here so it is reported only once.
 */
export function consumeAuthLink(target: Window): AuthLink {
  const { hash, search, pathname } = target.location;
  const params = [new URLSearchParams(hash.slice(1)), new URLSearchParams(search)];
  const has = (name: string) => params.some((group) => group.has(name));

  // A usable recovery link (implicit flow) carries its token in the hash. Without it,
  // whatever session is already open must not be mistaken for the link's.
  const [fragment] = params;
  const claimsRecovery = params.some((group) => group.get('type') === 'recovery');
  const recovery = fragment?.get('type') === 'recovery' && Boolean(fragment.get('access_token'));

  const error = has('error') || has('error_code') || has('error_description') || (claimsRecovery && !recovery);
  if (error) target.history.replaceState(null, '', pathname);

  return { recovery: !error && recovery, error };
}
