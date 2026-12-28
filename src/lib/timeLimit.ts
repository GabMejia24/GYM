export const TIME_LIMIT = 20_000;

/**
 * `send` that gives up after TIME_LIMIT, reading the answer included, and still ends when the
 * caller's signal says so. Running out of time rejects with an AbortError: the database client
 * repeats a read that fails for another reason, which would multiply the wait.
 */
export function withTimeLimit(send: typeof fetch): typeof fetch {
  return (input, init) => {
    const limit = new AbortController();
    const caller = init?.signal ?? (input instanceof Request ? input.signal : null);
    const giveUp = () => limit.abort(caller?.reason);
    if (caller?.aborted) giveUp();
    else caller?.addEventListener('abort', giveUp);
    // Not cleared when the answer starts: its body may stall too. After it is read this does nothing.
    setTimeout(() => {
      caller?.removeEventListener('abort', giveUp);
      limit.abort();
    }, TIME_LIMIT);
    return send(input, { ...init, signal: limit.signal });
  };
}
