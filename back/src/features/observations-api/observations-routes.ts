import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { IgnoredEffects, ObservationAnswer, OutsideAnswer } from '@app/module';
import { z } from 'zod';
import type { RateLimiter } from './rate-limiter';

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
  /** Keyed by registration. */
  limiter: RateLimiter,
  logError: (error: unknown, message: string) => void,
}

interface WireAnswer {
  id: string | null,
  outcome: ObservationAnswer['outcome'],
  reason?: string,
  /** The ids of an accepted message's `effects` written nowhere. */
  ignoredEffects?: IgnoredEffects,
}

const toWire = ({ id, answer }: OutsideAnswer): WireAnswer => ({
  id,
  outcome: answer.outcome,
  ...('reason' in answer ? { reason: answer.reason } : {}),
  ...(answer.outcome === 'accepted' && answer.ignoredEffects !== undefined ? { ignoredEffects: answer.ignoredEffects } : {}),
});

const echoedId = (item: unknown): string | null => {
  const id: unknown = typeof item === 'object' && item !== null ? (item as { id?: unknown }).id : undefined;
  return typeof id === 'string' && id.length <= ECHOED_ID_MAX_LENGTH ? id : null;
};

const bearerOf = (req: FastifyRequest): string | null => /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? null;

export const registerObservationsRoutes = (server: FastifyInstance, deps: ObservationsRouteDeps): void => {
  const callers = new WeakMap<FastifyRequest, { account: ServiceAccountIdentity, source: OutsideSource }>();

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
        return reply.code(429).header('Retry-After', String(Math.ceil(waitMs / 1000))).send({ error: 'Too many requests' });
      }
      callers.set(req, { account, source });
      return undefined;
    },
  }, async (req, reply) => {
    const caller = callers.get(req);
    if (caller === undefined) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid request', issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code })) });
    }
    const { messages } = parsed.data;
    const oversized = messages.map((item) => Buffer.byteLength(JSON.stringify(item) ?? '') > OBSERVATION_LIMIT_BYTES);
    try {
      const applied = await deps.apply(caller.account, caller.source, messages.filter((_, index) => !oversized[index]));
      let next = 0;
      const answers = messages.map((item, index): WireAnswer => (oversized[index]
        ? { id: echoedId(item), outcome: 'refused', reason: 'invalid_message' }
        : toWire(applied[next++])));
      return reply.send({ answers });
    } catch (error) {
      deps.logError(error, 'Applying the observations an outside source posted failed');
      return reply.code(500).send({ error: 'Applying the observations failed' });
    }
  });
};
