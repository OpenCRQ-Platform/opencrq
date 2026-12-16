import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The tRPC telemetry middleware reaches the logger, which parses the process config at import time.
vi.mock('./utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logTrace: vi.fn() }),
}));

const { COOKIE_OPTIONS, createContext, isJsonBody, publicProcedure, resolveRequestAuth, router, sessionExpirySignal, setAdminBearer } = await import('./trpc');
const { createLogger } = await import('./utils/logger');
const { schema } = await import('@app/module');
const { installQueryDependencyIndex, QueryDependencyIndex } = await import('./features/events/query-dependency-index');

describe('the query observation middleware', () => {
  afterEach(() => {
    installQueryDependencyIndex(null);
  });

  it('hands the tables a query declares in its meta to the dependency index', async () => {
    const index = new QueryDependencyIndex({ explain: () => Promise.reject(new Error('no plan expected')) });
    installQueryDependencyIndex(index);
    const caller = router({
      declared: publicProcedure.meta({ reads: [schema.users] }).query(() => 'declared'),
      undeclared: publicProcedure.query(() => 'undeclared'),
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a public procedure reads no field of the context
    }).createCaller({} as never);

    await caller.declared();
    await caller.undeclared();

    expect(index.readsOf('declared')).toEqual(['users']);
    expect(index.targetsOf(['jobs']).procedures).toEqual(['undeclared']);
  });
});

describe('the admin token bearer', () => {
  const ADMIN_TOKEN = '6f1c2e9a-1b3d-4c5e-8f7a-9b0c1d2e3f4a';
  const BEARER = { token: ADMIN_TOKEN, serviceAccountId: 'sa-admin', tenantId: 'tenant-1' };
  const request = (authorization: string) => ({ authResolved: false, cookies: {}, headers: { authorization }, authServiceAccount: null });

  afterEach(() => {
    setAdminBearer(null);
    vi.restoreAllMocks();
  });

  it('authenticates APP__ADMIN__TOKEN as the account it acts as, without reading the database', async () => {
    setAdminBearer(BEARER);
    const req = request(`Bearer ${ADMIN_TOKEN}`);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the admin path reads no database and no reply
    await resolveRequestAuth({} as never)(req as never, {} as never);
    expect(req.authServiceAccount).toEqual({ id: 'sa-admin', tenantId: 'tenant-1' });
  });

  it('logs a slow session lookup, naming the procedures of the request that waited on it', async () => {
    setAdminBearer(BEARER);
    vi.spyOn(process.hrtime, 'bigint').mockReturnValueOnce(0n).mockReturnValueOnce(600_000_000n);
    const info = { calls: [{ path: 'notifications.getUnreadCount' }, { path: 'dashboard.getScenarioSummaries' }] };
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the admin path reads no database and no reply, and the context reads only the paths of `info`
    const context = await createContext({} as never)({ req: request(`Bearer ${ADMIN_TOKEN}`), res: {}, info } as never);

    expect(context.serviceAccount).toEqual({ id: 'sa-admin', tenantId: 'tenant-1' });
    expect(createLogger().logTrace).toHaveBeenCalledWith('Slow tRPC context', expect.objectContaining({
      procedures: ['notifications.getUnreadCount', 'dashboard.getScenarioSummaries'],
      durationMs: 600,
    }));
  });

  it('is off until the account is provisioned', async () => {
    // A bare UUID is no service-account token: the token check refuses it before any read.
    const req = request(`Bearer ${ADMIN_TOKEN}`);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the refused token reads no database and no reply
    await resolveRequestAuth({} as never)(req as never, {} as never);
    expect(req.authServiceAccount).toBeNull();
  });
});

describe('sessionExpirySignal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('aborts immediately when the session is already expired', () => {
    const { signal } = sessionExpirySignal(new Date('2025-12-31T23:59:59Z'));
    expect(signal.aborted).toBe(true);
  });

  it('aborts exactly at the session expiry, not a tick before', () => {
    const { signal, dispose } = sessionExpirySignal(new Date('2026-01-01T00:00:10Z'));
    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(9_999);
    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(signal.aborted).toBe(true);
    dispose();
  });

  it('dispose() clears the timer so the signal never aborts on its own', () => {
    const { signal, dispose } = sessionExpirySignal(new Date('2026-01-01T00:00:10Z'));
    dispose();
    vi.advanceTimersByTime(60_000);
    expect(signal.aborted).toBe(false);
  });
});

describe('the session cookie options', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each(['production', 'development'])('keeps the cookie to same-site requests and gives it no Max-Age in %s', async (env) => {
    vi.stubEnv('NODE_ENV', env);
    vi.resetModules();

    const { COOKIE_OPTIONS: options } = await import('./trpc');

    expect(options.sameSite).toBe('lax');
    expect(options).not.toHaveProperty('maxAge');
    expect(COOKIE_OPTIONS).not.toHaveProperty('maxAge');
  });
});

describe('the mutation body guard', () => {
  it.each([undefined, 'application/json', 'application/json; charset=utf-8', 'Application/JSON'])('accepts %s', (contentType) => {
    expect(isJsonBody(contentType)).toBe(true);
  });

  it.each(['multipart/form-data; boundary=x', 'application/octet-stream', 'text/plain', 'application/x-www-form-urlencoded'])('refuses %s', (contentType) => {
    expect(isJsonBody(contentType)).toBe(false);
  });

  const requestWith = (contentType: string | undefined) => ({ req: { headers: { 'content-type': contentType } } });
  const callers = (ctx: object) => router({
    write: publicProcedure.mutation(() => 'written'),
    read: publicProcedure.query(() => 'read'),
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a public procedure reads no other field of the context
  }).createCaller(ctx as never);

  it('refuses a mutation whose body is not JSON, before the procedure runs', async () => {
    await expect(callers(requestWith('multipart/form-data; boundary=x')).write()).rejects.toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
  });

  it('serves a JSON mutation, a mutation with no body type, a query of any type, and a caller with no request', async () => {
    await expect(callers(requestWith('application/json')).write()).resolves.toBe('written');
    await expect(callers(requestWith(undefined)).write()).resolves.toBe('written');
    await expect(callers(requestWith('multipart/form-data')).read()).resolves.toBe('read');
    await expect(callers({}).write()).resolves.toBe('written');
  });
});
