import { fastify } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { ObservationsRouteDeps } from './observations-routes';
import { OBSERVATION_LIMIT_BYTES, OBSERVATIONS_BODY_LIMIT_BYTES, OBSERVATIONS_PATH, registerObservationsRoutes } from './observations-routes';
import { createInFlightGate, createRateLimiter } from './rate-limiter';

const ACCOUNT = { serviceAccountId: 'sa-1', tenantId: 'tenant-1' };
const SOURCE = { id: 'registration-1', sourceType: 'acme', closesItself: true };

const buildServer = (overrides: Partial<ObservationsRouteDeps> = {}) => {
  const deps: ObservationsRouteDeps = {
    authenticate: vi.fn().mockResolvedValue(ACCOUNT),
    findSource: vi.fn().mockResolvedValue(SOURCE),
    apply: vi.fn((_account, _source, items: ReadonlyArray<unknown>) => Promise.resolve(items.map((_, index) => ({ id: `m${index}`, answer: { outcome: 'accepted' as const } })))),
    record: vi.fn().mockResolvedValue(undefined),
    limiter: createRateLimiter({ capacity: 60, windowMs: 60_000 }),
    inFlight: createInFlightGate({ max: 4 }),
    logError: vi.fn(),
    ...overrides,
  };
  const server = fastify();
  registerObservationsRoutes(server, deps);
  return { server, deps };
};

const post = (server: ReturnType<typeof fastify>, payload: unknown, token: string | null = 'flgrn_token') => server.inject({
  method: 'POST',
  url: OBSERVATIONS_PATH,
  payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
  headers: { 'content-type': 'application/json', ...(token === null ? {} : { authorization: `Bearer ${token}` }) },
});

describe('POST /api/observations', () => {
  it('hands the messages to the service under the caller\'s source and answers each in order', async () => {
    const { server, deps } = buildServer();
    const res = await post(server, { messages: [{ id: 'a' }, { id: 'b' }] });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ answers: [{ id: 'm0', outcome: 'accepted' }, { id: 'm1', outcome: 'accepted' }] });
    expect(deps.apply).toHaveBeenCalledWith(ACCOUNT, SOURCE, [{ id: 'a' }, { id: 'b' }]);
  });

  it('answers an accepted message that counts nowhere with the note no_control', async () => {
    const { server } = buildServer({
      apply: vi.fn().mockResolvedValue([{ id: 'a', answer: { outcome: 'accepted', note: 'no_control' } }, { id: 'b', answer: { outcome: 'accepted' } }]),
    });
    const res = await post(server, { messages: [{ id: 'a' }, { id: 'b' }] });

    expect(res.json()).toEqual({ answers: [{ id: 'a', outcome: 'accepted', notes: ['no_control'] }, { id: 'b', outcome: 'accepted' }] });
  });

  it('answers 401 without a bearer or with one no account holds, and 403 for an account registered as no source', async () => {
    expect((await post(buildServer().server, { messages: [] }, null)).statusCode).toBe(401);
    const unknown = buildServer({ authenticate: vi.fn().mockResolvedValue(null) });
    const refused = await post(unknown.server, { messages: [] });
    expect(refused.statusCode).toBe(401);
    expect(refused.json()).toEqual({ error: 'Unauthorized' });
    const unregistered = buildServer({ findSource: vi.fn().mockResolvedValue(undefined) });
    const forbidden = await post(unregistered.server, { messages: [] });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json()).toEqual({ error: 'Forbidden' });
    expect(unregistered.deps.apply).not.toHaveBeenCalled();
  });

  it('refuses more than 200 messages, a body that is not JSON, and one past 1 MiB, applying nothing', async () => {
    const { server, deps } = buildServer();
    expect((await post(server, { messages: Array.from({ length: 201 }, (_, index) => ({ id: String(index) })) })).statusCode).toBe(400);
    expect((await post(server, '{"messages": [')).statusCode).toBe(400);
    expect((await post(server, { messages: [{ id: 'x', evidence: 'x'.repeat(OBSERVATIONS_BODY_LIMIT_BYTES) }] })).statusCode).toBe(413);
    expect((await post(server, { messages: [], source: 'acme' })).statusCode).toBe(400);
    expect(deps.apply).not.toHaveBeenCalled();
  });

  it('refuses a message past 64 KiB alone and applies the others', async () => {
    const { server, deps } = buildServer();
    const res = await post(server, { messages: [{ id: 'big', evidence: 'x'.repeat(OBSERVATION_LIMIT_BYTES) }, { id: 'small' }] });
    expect(res.json()).toEqual({ answers: [{ id: 'big', outcome: 'refused', reason: 'invalid_message' }, { id: 'm0', outcome: 'accepted' }] });
    expect(deps.apply).toHaveBeenCalledWith(ACCOUNT, SOURCE, [{ id: 'small' }]);
  });

  it('answers 429 with a Retry-After once the registration spent its calls', async () => {
    const { server } = buildServer({ limiter: createRateLimiter({ capacity: 1, windowMs: 60_000 }) });
    expect((await post(server, { messages: [] })).statusCode).toBe(200);
    const throttled = await post(server, { messages: [] });
    expect(throttled.statusCode).toBe(429);
    expect(throttled.headers['retry-after']).toBe('60');
  });

  it('answers 500 without detail when applying fails', async () => {
    const { server, deps } = buildServer({ apply: vi.fn().mockRejectedValue(new Error('boom')) });
    const res = await post(server, { messages: [{ id: 'a' }] });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'Applying the observations failed' });
    expect(deps.logError).toHaveBeenCalled();
  });

  it('answers 500, logs and records nothing when authenticating or finding the source fails', async () => {
    for (const overrides of [{ authenticate: vi.fn().mockRejectedValue(new Error('db down')) }, { findSource: vi.fn().mockRejectedValue(new Error('db down')) }]) {
      const { server, deps } = buildServer(overrides);
      const res = await post(server, { messages: [{ id: 'a' }] });
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual({ error: 'Internal server error' });
      expect(deps.logError).toHaveBeenCalled();
      expect(deps.record).not.toHaveBeenCalled();
    }
  });

  it('records nothing for a caller refused at the door', async () => {
    const unknown = buildServer({ authenticate: vi.fn().mockResolvedValue(null) });
    await post(unknown.server, '{"messages": [');
    await post(unknown.server, { messages: [] }, null);
    expect(unknown.deps.record).not.toHaveBeenCalled();
  });

  it('records each call with its answers, and a call refused whole with its reason', async () => {
    const { server, deps } = buildServer();
    await post(server, { messages: [{ id: 'big', evidence: 'x'.repeat(OBSERVATION_LIMIT_BYTES) }, { id: 'small' }] });
    await post(server, { messages: Array.from({ length: 201 }, (_, index) => ({ id: String(index) })) });
    await post(server, '{"messages": [');
    await post(server, { messages: [{ id: 'x', evidence: 'x'.repeat(OBSERVATIONS_BODY_LIMIT_BYTES) }] });
    expect(vi.mocked(deps.record).mock.calls.map(([, , call]) => call)).toEqual([
      { answers: [{ id: 'big', answer: { outcome: 'refused', reason: 'invalid_message' } }, { id: 'm0', answer: { outcome: 'accepted' } }] },
      { refusal: 'too_many_messages' },
      { refusal: 'not_json' },
      { refusal: 'body_too_large' },
    ]);
  });

  it('records a throttled source once per spell, and still answers when recording fails', async () => {
    const { server, deps } = buildServer({ limiter: createRateLimiter({ capacity: 1, windowMs: 60_000 }), record: vi.fn().mockRejectedValue(new Error('down')) });
    expect((await post(server, { messages: [] })).statusCode).toBe(200);
    await post(server, { messages: [] });
    expect((await post(server, { messages: [] })).statusCode).toBe(429);
    expect(vi.mocked(deps.record).mock.calls.map(([, , call]) => call)).toEqual([{ answers: [] }, { refusal: 'rate_limited' }]);
    expect(deps.logError).toHaveBeenCalled();
  });

  it('answers 429 while the source already runs as many calls as it may at once, recording the spell once', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const apply = vi.fn(async () => {
      await held;
      return [];
    });
    const { server, deps } = buildServer({ apply, inFlight: createInFlightGate({ max: 1 }) });
    const first = post(server, { messages: [] });
    await vi.waitFor(() => expect(apply).toHaveBeenCalled());
    const crowded = await post(server, { messages: [] });
    expect(crowded.statusCode).toBe(429);
    expect(crowded.headers['retry-after']).toBe('1');
    expect((await post(server, { messages: [] })).statusCode).toBe(429);
    release();
    expect((await first).statusCode).toBe(200);
    expect((await post(server, { messages: [] })).statusCode).toBe(200);
    expect(vi.mocked(deps.record).mock.calls.map(([, , call]) => call)).toEqual([{ refusal: 'too_many_at_once' }, { answers: [] }, { answers: [] }]);
  });

  it('frees the place of a call whose applying failed', async () => {
    const { server } = buildServer({ apply: vi.fn().mockRejectedValue(new Error('boom')), inFlight: createInFlightGate({ max: 1 }) });
    expect((await post(server, { messages: [] })).statusCode).toBe(500);
    expect((await post(server, { messages: [] })).statusCode).toBe(500);
  });
});
