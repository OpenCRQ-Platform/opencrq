import type { EventOrigin, OpenCtiReaderAccess, OpenctiThreatVisibility } from '@app/module';
import { READER_SCOPE_TTL_MS } from '@app/utils';
import type { ReaderAccessIssue, ThreatAccessIssue } from './reader-access-issue';
import type { ProductConnection, ReaderAuthorization } from './xtm-providers';
import { errorCategory, logCategory } from '../../../utils/error-category';
import { createLogger } from '../../../utils/logger';
import { ReaderTokenUnavailable } from '../../xtm-one/xtm-one-token-exchange';
import { issueOfTokenFailure } from './reader-access-issue';
import { isRecord, withinBudget } from './xtm-counterpart-utils';

const { logWarn } = createLogger({ feature: 'reader-markings' });

/**
 * What one OpenCRQ user may read in the tenant's OpenCTI (opencrq #31, #35): the marking
 * definitions they hold and who they are there (their id, individual, organizations, groups, the
 * BYPASS capability and the platform organization), asked of OpenCTI as that user (the short-lived
 * JWT XTM One signs for them), so OpenCTI's own rules decide, or with the connector token once the
 * tenant chose to show every member what the connector reads. A mirrored object is then read only when OpenCTI would show it to them: all its
 * markings are among theirs, and its organization sharing and authorized members admit them.
 *
 * An `issue` instead of a scope when the answer is unknown (no identity to sign for, a refusal, a
 * timeout, a malformed answer): the reader then holds no clearance and no membership, and sees only
 * unmarked, unrestricted mirrored objects (fail closed means seeing less, never nothing, as OpenAEV
 * ADR-009), and the issue says which category of failure it was.
 * `undefined` when the tenant has no OpenCTI connection: there is no OpenCTI to ask, and what it
 * mirrored stays in the database after the connection is removed, so `withReaderScope` narrows it as
 * if OpenCTI had not answered, without telling the reader an issue.
 *
 * Every tenant request reads it, so it is never waited for once known: a reader's last answer is
 * served at once and, past a minute, asked again in the background, so a right changed in OpenCTI
 * applies from the request after that refresh completes. Only a reader with no answer, or none read
 * for six hours, waits, and at most five seconds, after which it is answered fail closed while the
 * lookup goes on.
 */

const READER_SCOPE_KEPT_MS = 6 * 60 * 60_000;
const READER_SCOPE_FIRST_WAIT_MS = 5_000;
const READER_MARKINGS_TIMEOUT_MS = 5_000;
const MAX_CACHED_READERS = 5_000;
const BYPASS_CAPABILITY = 'BYPASS';

export const READER_MARKINGS_QUERY = 'query OpenCrqReaderScope { me { id individual_id allowed_marking { standard_id } objectOrganization { edges { node { id } } } groups { edges { node { id } } } capabilities { name } } settings { platform_organization { id } } }';

export interface ReaderScope {
  readonly markings: ReadonlyArray<string>,
  readonly access: OpenCtiReaderAccess,
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const uniqueSorted = (values: Array<string>): Array<string> => [...new Set(values)].sort();

/** The `standard_id`s of `me.allowed_marking`, or `null` when the answer is not that shape. */
export const parseAllowedMarkings = (answer: unknown): Array<string> | null => {
  const data = isRecord(answer) && isRecord(answer.data) ? answer.data : undefined;
  const me = data && isRecord(data.me) ? data.me : undefined;
  if (!me || !Array.isArray(me.allowed_marking)) {
    return null;
  }
  return uniqueSorted(me.allowed_marking.flatMap((marking: unknown) =>
    (isRecord(marking) && typeof marking.standard_id === 'string' ? [marking.standard_id] : [])));
};

/** The node ids of a connection (`{ edges: [{ node: { id } }] }`); a missing connection holds none. */
const connectionIds = (connection: unknown): Array<string> => {
  if (!isRecord(connection) || !Array.isArray(connection.edges)) {
    return [];
  }
  return uniqueSorted(connection.edges.flatMap((edge: unknown) =>
    (isRecord(edge) && isRecord(edge.node) && typeof edge.node.id === 'string' ? [edge.node.id] : [])));
};

/**
 * The reader's markings and OpenCTI identity, or `null` when the answer lacks `me`, its id, its
 * markings or the settings: an identity read in part could admit a reader to an organization's
 * objects on a guess, so it is no identity at all.
 */
export const parseReaderScope = (answer: unknown): ReaderScope | null => {
  const markings = parseAllowedMarkings(answer);
  const data = isRecord(answer) && isRecord(answer.data) ? answer.data : undefined;
  const me = data && isRecord(data.me) ? data.me : undefined;
  if (markings === null || !me || typeof me.id !== 'string' || !data || !isRecord(data.settings)) {
    return null;
  }
  const platformOrganization = data.settings.platform_organization;
  const capabilities = Array.isArray(me.capabilities) ? me.capabilities : [];
  return {
    markings,
    access: {
      userId: me.id,
      individualId: typeof me.individual_id === 'string' ? me.individual_id : null,
      organizationIds: connectionIds(me.objectOrganization),
      groupIds: connectionIds(me.groups),
      bypass: capabilities.some((capability: unknown) => isRecord(capability) && capability.name === BYPASS_CAPABILITY),
      platformOrganizationId: isRecord(platformOrganization) && typeof platformOrganization.id === 'string' ? platformOrganization.id : null,
    },
  };
};

/** The code of OpenCTI's refusal: GraphQL refuses with a 200 whose `errors` carry one. */
const refusalCode = (answer: unknown): string | null => {
  const errors = isRecord(answer) && Array.isArray(answer.errors) ? answer.errors : [];
  const first: unknown = errors[0];
  return isRecord(first) && isRecord(first.extensions) ? logCategory(first.extensions.code) : null;
};

/** Why OpenCTI's answer holds no scope. */
const unreadableAnswer = (answer: unknown): string => (
  isRecord(answer) && Array.isArray(answer.errors) && isRecord(answer.errors[0])
    ? `OpenCTI refused the query: ${refusalCode(answer) ?? 'no error code'}`
    : 'the answer lacks the reader scope fields'
);

/**
 * OpenCTI resolves a token XTM One signed to a user by the token's email and, with none to answer to
 * it, runs the query as nobody: `AUTH_REQUIRED` (`authenticateUserFromRequest`). Any token it fails
 * to resolve is refused alike, but this one was signed for the reader a moment ago, so an account
 * that does not exist is by far the likeliest cause.
 */
const UNRECOGNISED_READER_CODE = 'AUTH_REQUIRED';

/** What a reader may be told of OpenCTI's refusal of their query; null for an answer that refuses nothing. */
export const issueOfRefusal = (answer: unknown): ReaderAccessIssue | null => {
  if (!isRecord(answer) || !Array.isArray(answer.errors) || answer.errors.length === 0) {
    return null;
  }
  return refusalCode(answer) === UNRECOGNISED_READER_CODE ? 'no_account' : 'unavailable';
};

/** `failure` is for the log only; `issue` is what a reader may be told. */
type ScopeAnswer = { ok: true, scope: ReaderScope } | { ok: false, failure: string, issue: ReaderAccessIssue };

const unavailable = (failure: string): ScopeAnswer => ({ ok: false, failure, issue: 'unavailable' });

const fetchReaderScope = async (
  connection: ProductConnection,
  authorization: ReaderAuthorization,
  fetchImpl: FetchLike,
): Promise<ScopeAnswer> => {
  const base = connection.url.replace(/\/+$/, '');
  let bearer: string | null;
  try {
    bearer = await authorization('opencti', connection);
  } catch (err) {
    // Nothing has been sent to OpenCTI yet.
    return {
      ok: false,
      failure: err instanceof ReaderTokenUnavailable ? err.failure : `obtaining the reader's token failed: ${errorCategory(err)}`,
      issue: issueOfTokenFailure(err),
    };
  }
  if (!bearer) {
    return {
      ok: false,
      failure: `no token could be signed for the reader: ${authorization.unsigned ?? 'no reason given'}`,
      issue: 'unavailable',
    };
  }
  const res = await fetchImpl(`${base}/graphql`, {
    method: 'POST',
    // Never logged: the header carries the reader's token.
    headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: READER_MARKINGS_QUERY }),
    signal: AbortSignal.timeout(READER_MARKINGS_TIMEOUT_MS),
  });
  if (!res.ok) {
    return unavailable(`OpenCTI answered HTTP ${res.status}`);
  }
  let answer: unknown;
  try {
    answer = await res.json();
  } catch (err) {
    // A page answering for OpenCTI (a proxy, a wrong URL) is an answer, not a failed request.
    if (err instanceof SyntaxError) {
      return unavailable('OpenCTI answered something other than JSON');
    }
    throw err;
  }
  const scope = parseReaderScope(answer);
  if (scope) {
    return { ok: true, scope };
  }
  return { ok: false, failure: unreadableAnswer(answer), issue: issueOfRefusal(answer) ?? 'unavailable' };
};

/** What OpenCTI lets a reader read, or why that is unknown. */
export type ReaderScopeAnswer = { scope: ReaderScope } | { issue: ReaderAccessIssue };

const lookUpReaderScope = async (
  tenantId: string, userId: string, connection: ProductConnection, authorization: ReaderAuthorization, fetchImpl: FetchLike,
): Promise<ReaderScopeAnswer> => {
  let answer: ScopeAnswer;
  try {
    answer = await fetchReaderScope(connection, authorization, fetchImpl);
  } catch (err) {
    answer = unavailable(`the request failed: ${errorCategory(err)}`);
  }
  if (!answer.ok) {
    logWarn('OpenCTI reader scope unresolved', { tenantId, userId, reason: answer.failure });
    return { issue: answer.issue };
  }
  return { scope: answer.scope };
};

/**
 * A reader's last answer, and the last scope read for them, which an `unavailable` refresh keeps.
 * `answer` is what a read gets: settled, except while the first lookup runs and before its wait ends.
 */
interface ScopeEntry {
  answer: Promise<ReaderScopeAnswer>,
  kept: ReaderScope | null,
  freshUntil: number,
  keptUntil: number,
  refreshStartedAt: number,
}

interface ReaderScopeTiming {
  /** How long an answer is served without asking OpenCTI again. */
  freshMs: number,
  /** How long an answer is served at all. */
  keptMs: number,
  /** How long the first read of a reader waits for OpenCTI before it is answered fail closed. */
  firstWaitMs: number,
  capacity: number,
}

const DEFAULT_TIMING: ReaderScopeTiming = {
  freshMs: READER_SCOPE_TTL_MS,
  keptMs: READER_SCOPE_KEPT_MS,
  firstWaitMs: READER_SCOPE_FIRST_WAIT_MS,
  capacity: MAX_CACHED_READERS,
};

const UNAVAILABLE: ReaderScopeAnswer = { issue: 'unavailable' };

export interface ReaderMarkingsResolver {
  resolve: (
    tenantId: string,
    userId: string,
    connection: ProductConnection | undefined,
    threatVisibility: OpenctiThreatVisibility,
    authorization: ReaderAuthorization,
  ) => Promise<ReaderScopeAnswer | undefined>,
  clear: () => void,
}

export const createReaderMarkingsResolver = (
  fetchImpl: FetchLike = fetch,
  now: () => number = Date.now,
  timing: Partial<ReaderScopeTiming> = {},
): ReaderMarkingsResolver => {
  const { freshMs, keptMs, firstWaitMs, capacity } = { ...DEFAULT_TIMING, ...timing };
  const cache = new Map<string, ScopeEntry>();

  const settle = (key: string, entry: ScopeEntry, answer: ReaderScopeAnswer) => {
    if (cache.get(key) !== entry) {
      return;
    }
    const at = now();
    entry.freshUntil = at + freshMs;
    // An outage keeps the scope last read until it expires, and never extends it; a refusal is an
    // answer about the reader and replaces it.
    if ('issue' in answer && answer.issue === 'unavailable' && entry.kept !== null) {
      return;
    }
    entry.kept = 'scope' in answer ? answer.scope : null;
    entry.answer = Promise.resolve(answer);
    entry.keptUntil = at + keptMs;
    // Re-inserted, so that eviction drops the reader whose answer is the oldest.
    cache.delete(key);
    cache.set(key, entry);
  };

  const lookUp = (key: string, entry: ScopeEntry, look: () => Promise<ReaderScopeAnswer>) => {
    entry.refreshStartedAt = now();
    const lookup = look();
    void lookup.then((answer) => settle(key, entry, answer));
    return lookup;
  };

  return {
    resolve: (tenantId, userId, connection, threatVisibility, authorization) => {
      if (!connection?.url) {
        return Promise.resolve(undefined);
      }
      const look = () => lookUpReaderScope(tenantId, userId, connection, authorization, fetchImpl);
      // A scope read under the other visibility was asked with another bearer.
      const key = `${tenantId}:${userId}:${threatVisibility}`;
      const at = now();
      const cached = cache.get(key);
      if (cached && cached.keptUntil > at) {
        // A lookup that never settles stops counting as under way after a fresh window.
        const refreshing = at - cached.refreshStartedAt < freshMs;
        if (cached.freshUntil <= at && !refreshing) {
          lookUp(key, cached, look);
        }
        return cached.answer;
      }
      const entry: ScopeEntry = { answer: Promise.resolve(UNAVAILABLE), kept: null, freshUntil: at + freshMs, keptUntil: at + keptMs, refreshStartedAt: at };
      cache.delete(key);
      if (cache.size >= capacity) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) {
          cache.delete(oldest);
        }
      }
      cache.set(key, entry);
      entry.answer = withinBudget(lookUp(key, entry, look), firstWaitMs).then((answer) => answer ?? UNAVAILABLE);
      return entry.answer;
    },
    clear: () => cache.clear(),
  };
};

/**
 * The person's origin narrowed by what OpenCTI answered for them, and what the screens may tell them
 * of it. A tenant that shows every member what the connector reads can only tell them that the
 * connector's own read failed. A tenant with no OpenCTI connection (`answer` undefined) reads as an
 * unanswered reader, and `xtm.readerAccess` tells it only while it holds a threat that hides.
 */
export const withReaderScope = (
  origin: Extract<EventOrigin, { type: 'client' }>,
  answer: ReaderScopeAnswer | undefined,
  threatVisibility: OpenctiThreatVisibility,
): { origin: Extract<EventOrigin, { type: 'client' }>, readerAccessIssue: ThreatAccessIssue | null } => {
  if (answer === undefined) {
    return { origin: { ...origin, markings: null, openctiAccess: null }, readerAccessIssue: 'no_connection' };
  }
  const read = 'scope' in answer ? answer.scope : null;
  const issue = 'issue' in answer ? answer.issue : null;
  return {
    origin: { ...origin, markings: read?.markings ?? null, openctiAccess: read?.access ?? null },
    // The connector's token is not the member's: whatever failed, nothing is the member's to fix.
    readerAccessIssue: issue !== null && threatVisibility === 'service_account' ? 'connector_unavailable' : issue,
  };
};

/** The process-wide resolver the tenant procedure reads through. */
export const readerMarkings = createReaderMarkingsResolver();
