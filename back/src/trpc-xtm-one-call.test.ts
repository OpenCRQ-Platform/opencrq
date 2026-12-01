import { afterEach, describe, expect, it, vi } from 'vitest';

// The tRPC telemetry middleware reaches the logger, which parses the process config at import time.
vi.mock('./utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logTrace: vi.fn() }),
}));

const mocks = vi.hoisted(() => ({ authenticateXtmOneJwt: vi.fn() }));
vi.mock('./features/xtm-one/xtm-one-auth', () => ({
  authenticateXtmOneJwt: mocks.authenticateXtmOneJwt,
  looksLikeJwt: (token: string) => token.includes('.'),
  XTM_ONE_SESSION_ID: 'xtm-one-jwt',
}));

const { resolveRequestAuth, setXtmOneCallHook } = await import('./trpc');

const request = (authorization: string) => ({ authResolved: false, cookies: {}, headers: { authorization } });

const authenticate = async (authorization: string) => {
  const req = request(authorization);
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a bearer token reads no reply, and the token check is mocked
  await resolveRequestAuth({} as never)(req as never, {} as never);
  return req;
};

describe('the XTM One call counter', () => {
  afterEach(() => {
    setXtmOneCallHook(undefined);
    mocks.authenticateXtmOneJwt.mockReset();
  });

  it('counts a request authenticated by an XTM One token, once', async () => {
    const hook = vi.fn();
    setXtmOneCallHook(hook);
    mocks.authenticateXtmOneJwt.mockResolvedValue({ user: { id: 'user-1' }, expiresAt: new Date() });

    await authenticate('Bearer header.payload.signature');

    expect(hook).toHaveBeenCalledOnce();
  });

  it('counts nothing for a token XTM One does not vouch for', async () => {
    const hook = vi.fn();
    setXtmOneCallHook(hook);
    mocks.authenticateXtmOneJwt.mockResolvedValue(null);

    // The service account lookup is the next scheme tried, and reads the database.
    await authenticate('Bearer header.payload.signature').catch(() => undefined);

    expect(hook).not.toHaveBeenCalled();
  });

  it('never breaks the request when the counter throws', async () => {
    setXtmOneCallHook(() => {
      throw new Error('counter down');
    });
    mocks.authenticateXtmOneJwt.mockResolvedValue({ user: { id: 'user-1' }, expiresAt: new Date() });

    const req = await authenticate('Bearer header.payload.signature');

    expect(req).toHaveProperty('authUser');
  });
});
