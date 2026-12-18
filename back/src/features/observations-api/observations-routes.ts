import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { FindingSourceCallRefusal, IgnoredEffects, ObservationAnswer, OutsideAnswer } from '@app/module';
import { z } from 'zod';
import type { InFlightGate, RateLimiter } from './rate-limiter';

/**
 * `POST /api/observations` {messages}: an outside connector's observation messages and closings, as
 * the module's schema takes them, answered once each and in order. The source is the outside source
 * the bearer's service account is registered as, never a field of the body.
 */
export const OBSERVATIONS_PATH = '/api/observations';
export const OBSERVATIONS_BODY_LIMIT_BYTES = 1024 * 1024;
export const OBSERVATION_LIMIT_BYTES = 64 * 1024;
export const OBSERVATIONS_PER_CALL_MAX = 200;
const ECHOED_ID_MAX_LENGTH = 2048;

const requestSchema = z.strictObject({ messages: z.array(z.unknown()).max(OBSERVATIONS_PER_CALL_MAX) });

export interface ServiceAccountIdentity {
  serviceAccountId: string,
  tenantId: string,
}

export interface OutsideSource {
  id: string,
  sourceType: string,
  closesItself: boolean,
}

export interface ObservationsRouteDeps {
  /** The account a bearer token authenticates, null for a token unknown, revoked or expired. */
  authenticate: (rawToken: string) => Promise<ServiceAccountIdentity | null>,
  /** The outside source the account is registered as, undefined for an account registered as none. */
  findSource: (account: ServiceAccountIdentity) => Promise<OutsideSource | undefined>,
  apply: (account: ServiceAccountIdentity, source: OutsideSource, items: ReadonlyArray<unknown>) => Promise<ReadonlyArray<OutsideAnswer>>,
  /** Keeps what a call got, for the source's own page: never fails the call. */
  record: (account: ServiceAccountIdentity, source: OutsideSource, call: { answers: ReadonlyArray<OutsideAnswer> } | { refusal: FindingSourceCallRefusal }) => Promise<void>,
  /** Keyed by registration. */
  limiter: RateLimiter,
  /** Keyed by registration: what bounds the database work one token can hold at once. */
  inFlight: InFlightGate,
  logError: (error: unknown, message: string) => void,
}

interface WireAnswer {
  id: string | null,
  outcome: ObservationAnswer['outcome'],
  reason?: string,
  /** Why the hints of a message whose asset is unknown named none: they named several. */
  detail?: string,
  /** What an accepted message should know of how it was filed: `no_control`, an attack counting nowhere until a rule files it. */
  notes?: Array<string>,
  /** The ids of an accepted message's `effects` written nowhere. */
  ignoredEffects?: IgnoredEffects,
}

const toWire = ({ id, answer }: OutsideAnswer): WireAnswer => ({
  id,
  outcome: answer.outcome,
  ...('reason' in answer ? { reason: answer.reason } : {}),
  ...(answer.outcome === 'asset_unknown' && answer.detail !== undefined ? { detail: answer.detail } : {}),
  ...(answer.outcome === 'accepted' && answer.note !== undefined ? { notes: [answer.note] } : {}),
  ...(answer.outcome === 'accepted' && answer.ignoredEffects !== undefined ? { ignoredEffects: answer.ignoredEffects } : {}),
});

const echoedId = (item: unknown): string | null => {
  const id: unknown = typeof item === 'object' && item !== null ? (item as { id?: unknown }).id : undefined;
  return typeof id === 'string' && id.length <= ECHOED_ID_MAX_LENGTH ? id : null;
};

const bearerOf = (req: FastifyRequest): string | null => /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? null;

const parserRefusal = (code: string | undefined): FindingSourceCallRefusal => {
  if (code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
    return 'body_too_large';
  }
  return code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' ? 'invalid_request' : 'not_json';
};

export const registerObservationsRoutes = (server: FastifyInstance, deps: ObservationsRouteDeps): void => {
  const callers = new WeakMap<FastifyRequest, { account: ServiceAccountIdentity, source: OutsideSource }>();
  // A throttled source keeps calling: its refusal is recorded once per spell, not once per call.
  const throttled = new Set<string>();
  const crowded = new Set<string>();
  const record: ObservationsRouteDeps['record'] = async (account, source, call) => {
    try {
      await deps.record(account, source, call);
    } catch (error) {
      deps.logError(error, 'Recording a call of an outside source failed');
    }
  };

  server.post(OBSERVATIONS_PATH, {
    bodyLimit: OBSERVATIONS_BODY_LIMIT_BYTES,
    // Before the body is read, so an unauthenticated or throttled caller costs no parsing.
    onRequest: async (req, reply) => {
      const token = bearerOf(req);
      const account = token === null ? null : await deps.authenticate(token);
      if (account === null) {
        return reply.code(401).send({ error: 'Unauthorized' });
      }
      const source = await deps.findSource(account);
      if (source === undefined) {
        return reply.code(403).send({ error: 'Forbidden' });
      }
      const waitMs = deps.limiter.take(source.id);
      if (waitMs > 0) {
        if (!throttled.has(source.id)) {
          throttled.add(source.id);
          await record(account, source, { refusal: 'rate_limited' });
        }
        return reply.code(429).header('Retry-After', String(Math.ceil(waitMs / 1000))).send({ error: 'Too many requests' });
      }
      throttled.delete(source.id);
      callers.set(req, { account, source });
      return undefined;
    },
    // Also takes what `onRequest` threw, before any caller is known. The body is parsed after
    // `onRequest`, so a caller whose body the parser refused is known.
    errorHandler: async (error: { code?: string, statusCode?: number }, req, reply) => {
      const statusCode = error.statusCode ?? 500;
      if (statusCode < 400 || statusCode >= 500) {
        deps.logError(error, 'Answering a call of an outside source failed');
        return reply.code(500).send({ error: 'Internal server error' });
      }
      const caller = callers.get(req);
      if (caller !== undefined) {
        await record(caller.account, caller.source, { refusal: parserRefusal(error.code) });
      }
      return reply.code(statusCode).send({ error: statusCode === 413 ? 'Payload too large' : 'Invalid request' });
    },
  }, async (req, reply) => {
    const caller = callers.get(req);
    if (caller === undefined) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) {
      const tooMany = parsed.error.issues.some((issue) => issue.code === 'too_big' && issue.path.join('.') === 'messages');
      await record(caller.account, caller.source, { refusal: tooMany ? 'too_many_messages' : 'invalid_request' });
      return reply.code(400).send({ error: 'Invalid request', issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code })) });
    }
    const { source } = caller;
    // Taken after the body is read rather than at the door, so a caller dropping its connection cannot free a place its work still holds.
    if (!deps.inFlight.enter(source.id)) {
      if (!crowded.has(source.id)) {
        crowded.add(source.id);
        await record(caller.account, source, { refusal: 'too_many_at_once' });
      }
      return reply.code(429).header('Retry-After', '1').send({ error: 'Too many requests' });
    }
    crowded.delete(source.id);
    const { messages } = parsed.data;
    const oversized = messages.map((item) => Buffer.byteLength(JSON.stringify(item) ?? '') > OBSERVATION_LIMIT_BYTES);
    try {
      const applied = await deps.apply(caller.account, caller.source, messages.filter((_, index) => !oversized[index]));
      let next = 0;
      const answers = messages.map((item, index): OutsideAnswer => (oversized[index]
        ? { id: echoedId(item), answer: { outcome: 'refused', reason: 'invalid_message' } }
        : applied[next++]));
      await record(caller.account, caller.source, { answers });
      return reply.send({ answers: answers.map(toWire) });
    } catch (error) {
      deps.logError(error, 'Applying the observations an outside source posted failed');
      return reply.code(500).send({ error: 'Applying the observations failed' });
    } finally {
      deps.inFlight.leave(source.id);
    }
  });
};
