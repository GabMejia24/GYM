import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { withTimeLimit } from '@/lib/timeLimit';

/** Answers only to its signal, like a request on a dead connection. */
const hang = ((_: RequestInfo | URL, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    const signal = init!.signal!;
    if (signal.aborted) return reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason));
  })) as typeof fetch;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('gives up after 20 seconds', async () => {
  const outcome = expect(withTimeLimit(hang)('https://example.test')).rejects.toMatchObject({ name: 'AbortError' });
  await vi.advanceTimersByTimeAsync(20_000);
  await outcome;
});

it("still ends when the caller's signal says so, with the caller's reason", async () => {
  const caller = new AbortController();
  const limited = withTimeLimit(hang);
  const outcome = expect(limited('https://example.test', { signal: caller.signal })).rejects.toBe('enough');
  caller.abort('enough');
  await outcome;
  // Already aborted before being sent.
  await expect(limited('https://example.test', { signal: caller.signal })).rejects.toBe('enough');
  await expect(limited(new Request('https://example.test', { signal: AbortSignal.abort('gone') }))).rejects.toBe('gone');
});

it('passes on an answer that arrives in time', async () => {
  const answer = new Response('ok');
  const send = vi.fn(async () => answer);
  expect(await withTimeLimit(send as unknown as typeof fetch)('https://example.test', { method: 'POST' })).toBe(answer);
  expect(send).toHaveBeenCalledWith('https://example.test', { method: 'POST', signal: expect.any(AbortSignal) });
});
