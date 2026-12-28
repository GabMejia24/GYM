import { beforeEach, describe, expect, it } from 'vitest';
import { consumeAuthLink } from '@/auth/authLink';

beforeEach(() => window.history.replaceState(null, '', '/'));

describe('consumeAuthLink', () => {
  it('reports nothing for a normal address', () => {
    window.history.replaceState(null, '', '/cuentas');
    expect(consumeAuthLink(window)).toEqual({ recovery: false, error: false });
    expect(window.location.pathname).toBe('/cuentas');
  });

  it('detects a recovery link and leaves it for the client to read', () => {
    window.history.replaceState(null, '', '/#access_token=test-token&type=recovery');
    expect(consumeAuthLink(window)).toEqual({ recovery: true, error: false });
    expect(window.location.hash).toContain('access_token');
  });

  it.each(['/#type=recovery', '/#type=recovery&access_token='])('treats %s as a failed link', (address) => {
    window.history.replaceState(null, '', address);
    expect(consumeAuthLink(window)).toEqual({ recovery: false, error: true });
    expect(window.location.hash).toBe('');
  });

  it.each(['/#error=access_denied&error_code=otp_expired', '/?error=access_denied&error_description=expired'])(
    'detects an expired link and cleans the address (%s)',
    (address) => {
      window.history.replaceState(null, '', address);
      expect(consumeAuthLink(window)).toEqual({ recovery: false, error: true });
      expect(window.location.hash + window.location.search).toBe('');
    },
  );
});
