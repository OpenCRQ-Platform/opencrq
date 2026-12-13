import { StructuredError } from '@app/utils';
import { uuidv7 } from 'uuidv7';
import type { ObservationAnswer, SentAsset } from '../supporting-assets/observation-message';
import type { FindingSourcePushIdentity } from '../supporting-assets/constants';
import type { FindingSourceCallRefusal, PushedSourceState, UnappliedObservationOutcome } from './constants';
import { isUniqueViolationOf } from '../../db/pg-errors';
import { defineService } from '../../registry';
import { requireTenantId } from '../../security';
import { serviceAccountTokensService } from '../service-account-tokens/service';
import { serviceAccountsService } from '../service-accounts/service';
import { FINDING_SOURCE_TYPE_PATTERN, RESERVED_FINDING_SOURCE_TYPES } from '../supporting-assets/constants';
import { derivePushedSourceState, FINDING_SOURCE_ACTIVITY_RETENTION_DAYS, UNAPPLIED_MESSAGES_KEPT_PER_CALL, UNAPPLIED_SUBJECT_UNKNOWN } from './constants';
import { findingSourcesRepository } from './repository';
import { sentHintsText, sentSourceAssetIdText } from './sent-asset';

const SOURCE_TYPE_UNIQUE = 'finding_source_registrations_source_uq';

export type FindingSourceTypeRefusal = 'reserved' | 'malformed' | 'taken';

/** A source type no outside source may take: one of the platform's own, malformed, or already registered in the tenant. */
export class FindingSourceTypeRefusedError extends StructuredError {
  override readonly name: string = 'FindingSourceTypeRefusedError';

  override readonly reason: FindingSourceTypeRefusal;

  constructor(reason: FindingSourceTypeRefusal) {
    super('This source type cannot be registered', { data: { reason } });
    this.reason = reason;
  }
}

export class FindingSourceNotFoundError extends StructuredError {
  override readonly name: string = 'FindingSourceNotFoundError';

  constructor() {
    super('This finding source does not exist', { data: {} });
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
const UNAPPLIED_ROWS_MAX = 100;
const MESSAGE_ID_MAX_LENGTH = 512;
const PURGE_BATCH = 1_000;

const retentionStart = (now: Date): Date => new Date(now.getTime() - FINDING_SOURCE_ACTIVITY_RETENTION_DAYS * DAY_MS);

/** One answer a pushed source got for one of its items: a closing has no id. */
export interface RecordedAnswer {
  id: string | null,
  answer: ObservationAnswer,
  sent?: SentAsset,
  subjectUnknown?: true,
}

export type RecordedCall = { answers: ReadonlyArray<RecordedAnswer> } | { refusal: FindingSourceCallRefusal };

export interface PushedSourceSummary {
  id: string,
  sourceType: string,
  pushIdentity: FindingSourcePushIdentity | null,
  closesItself: boolean,
  serviceAccountId: string | null,
  /** An outside source's, kept on its account; XTM One's is the product's own. */
  description: string | null,
  createdAt: Date,
  state: PushedSourceState,
  lastMessageAt: Date | null,
  /** Its open observations. */
  objects: number,
  /** Every observation it holds, which a deletion leaves on their findings. */
  observations: number,
  acceptedInRetention: number,
  assetUnknownInRetention: number,
  /** The messages refused, and each call refused whole as one. */
  refusedInRetention: number,
}

export interface UnappliedRow {
  id: string,
  receivedAt: Date,
  /** Null on a whole call, and on an item that named no readable id. */
  messageId: string | null,
  outcome: UnappliedObservationOutcome | 'call_refused',
  reason: string | null,
  sourceAssetId: string | null,
  hints: string | null,
}

const byNewest = (a: UnappliedRow, b: UnappliedRow): number => b.receivedAt.getTime() - a.receivedAt.getTime() || b.id.localeCompare(a.id);

const callRows = (tenantId: string, registrationId: string, call: RecordedCall) => {
  const receivedAt = new Date();
  const base = { id: uuidv7(), tenantId, registrationId, receivedAt };
  if ('refusal' in call) {
    return { row: { ...base, callRefusal: call.refusal }, unapplied: [] };
  }
  const tally = { accepted: 0, ignored: 0, assetUnknown: 0, refused: 0 };
  const unapplied: Array<{
    id: string, tenantId: string, registrationId: string, receivedAt: Date, messageId: string | null, outcome: UnappliedObservationOutcome, reason: string | null,
    sourceAssetId: string | null, hints: string | null,
  }> = [];
  for (const { id: messageId, answer, sent, subjectUnknown } of call.answers) {
    const unappliedRow = { id: uuidv7(), tenantId, registrationId, receivedAt, messageId: messageId?.slice(0, MESSAGE_ID_MAX_LENGTH) ?? null, sourceAssetId: null, hints: null };
    if (answer.outcome === 'accepted') {
      tally.accepted++;
    } else if (answer.outcome === 'ignored') {
      tally.ignored++;
    } else if (answer.outcome === 'asset_unknown') {
      tally.assetUnknown++;
      unapplied.push({
        ...unappliedRow,
        outcome: 'asset_unknown',
        reason: answer.detail ?? (subjectUnknown ? UNAPPLIED_SUBJECT_UNKNOWN : null),
        sourceAssetId: sentSourceAssetIdText(sent?.sourceAssetId ?? null),
        hints: sentHintsText(sent?.hints ?? null),
      });
    } else {
      tally.refused++;
      unapplied.push({ ...unappliedRow, outcome: 'refused', reason: answer.reason });
    }
  }
  return { row: { ...base, ...tally }, unapplied: unapplied.slice(0, UNAPPLIED_MESSAGES_KEPT_PER_CALL) };
};

export const findingSourcesService = defineService('findingSources', findingSourcesRepository)
  .dependsOn(() => [serviceAccountsService, serviceAccountTokensService])
  .implement({
    listOutsideSources: ({ repo }) => repo.findOutsideSources(),

    /** The outside source an account calls as, undefined for an account that carries none. */
    findOutsideSourceByAccount: ({ repo }, serviceAccountId: string) => repo.findOutsideSourceByAccount(serviceAccountId),

    /**
     * Registers an outside source with the service account it alone calls as, and returns that
     * account's first token, which is shown once and never stored in clear. The token opens the
     * observations endpoint and no other route, and does not expire: it is rotated or revoked from
     * the source itself.
     */
    registerOutsideSource: async ({ atomic, eventOrigin }, input: { sourceType: string, closesItself: boolean, description?: string | null }) => {
      const tenantId = requireTenantId(eventOrigin);
      if (!FINDING_SOURCE_TYPE_PATTERN.test(input.sourceType)) {
        throw new FindingSourceTypeRefusedError('malformed');
      }
      if (RESERVED_FINDING_SOURCE_TYPES.includes(input.sourceType)) {
        throw new FindingSourceTypeRefusedError('reserved');
      }
      return atomic(async ({ repo, deps }) => {
        const id = uuidv7();
        const serviceAccountId = uuidv7();
        await deps.serviceAccounts.createServiceAccount({
          id: serviceAccountId,
          name: `Finding source ${input.sourceType}`,
          description: input.description ?? null,
        });
        try {
          await repo.insertOutsideSource({ id, tenantId, source: input.sourceType, closesItself: input.closesItself, serviceAccountId });
        } catch (error) {
          if (isUniqueViolationOf(error, SOURCE_TYPE_UNIQUE)) {
            throw new FindingSourceTypeRefusedError('taken');
          }
          throw error;
        }
        const { plainToken } = await deps.serviceAccountTokens.generateToken({ serviceAccountId, name: input.sourceType, expiresAt: null, scope: 'observations' });
        return { id, serviceAccountId, plainToken };
      });
    },

    /**
     * Removes an outside source: its account's tokens are revoked and the account disabled, and its
     * observations stay, still attributed to its source type.
     */
    deleteOutsideSource: async ({ atomic }, id: string) => atomic(async ({ repo, deps }) => {
      const source = await repo.findOutsideSourceById(id);
      if (source === undefined) {
        throw new FindingSourceNotFoundError();
      }
      await repo.deleteOutsideSource(id);
      if (source.serviceAccountId !== null) {
        await deps.serviceAccountTokens.revokeAccountTokens(source.serviceAccountId);
        await deps.serviceAccounts.updateServiceAccount(source.serviceAccountId, { active: false });
      }
    }),

    /** Changes what a person may change of an outside source: never its source type, which rules and observations name. */
    updateOutsideSource: async ({ atomic }, id: string, values: { description: string | null, closesItself: boolean }) => atomic(async ({ repo, deps }) => {
      const source = await repo.findOutsideSourceById(id);
      if (source === undefined) {
        throw new FindingSourceNotFoundError();
      }
      await repo.updateOutsideSourceClosings(id, values.closesItself);
      if (source.serviceAccountId !== null) {
        await deps.serviceAccounts.updateServiceAccount(source.serviceAccountId, { description: values.description });
      }
    }),

    /**
     * Revokes every token of the source's account and issues one, which only the observations
     * endpoint takes, and returns it once. Also what gives a revoked source a token again.
     */
    rotateOutsideSourceToken: async ({ atomic }, id: string) => atomic(async ({ repo, deps }) => {
      const source = await repo.lockOutsideSource(id);
      if (source?.serviceAccountId == null) {
        throw new FindingSourceNotFoundError();
      }
      await deps.serviceAccountTokens.revokeAccountTokens(source.serviceAccountId);
      const { plainToken } = await deps.serviceAccountTokens.generateToken({ serviceAccountId: source.serviceAccountId, name: source.sourceType, expiresAt: null, scope: 'observations' });
      return { plainToken };
    }),

    /** Every call of the source is refused until a token is rotated; the source and its observations stay. */
    revokeOutsideSourceToken: async ({ atomic }, id: string) => atomic(async ({ repo, deps }) => {
      const source = await repo.lockOutsideSource(id);
      if (source?.serviceAccountId == null) {
        throw new FindingSourceNotFoundError();
      }
      await deps.serviceAccountTokens.revokeAccountTokens(source.serviceAccountId);
    }),

    /**
     * Records one call of a pushed source: its counts, and the first `UNAPPLIED_MESSAGES_KEPT_PER_CALL`
     * of its messages not applied. Never a row per accepted message.
     */
    recordCall: async ({ atomic, eventOrigin }, registrationId: string, call: RecordedCall) => {
      const { row, unapplied } = callRows(requireTenantId(eventOrigin), registrationId, call);
      await atomic(async ({ repo }) => {
        await repo.insertCall(row);
        if (unapplied.length > 0) {
          await repo.insertUnappliedMessages(unapplied);
        }
      });
    },

    /** Records a call of a push identity, once it registered at its first push. */
    recordPushCall: async ({ atomic, eventOrigin }, pushIdentity: FindingSourcePushIdentity, answers: ReadonlyArray<RecordedAnswer>) => {
      const tenantId = requireTenantId(eventOrigin);
      await atomic(async ({ repo }) => {
        const registrationId = await repo.findPushRegistrationId(pushIdentity);
        if (registrationId === undefined) {
          return;
        }
        const { row, unapplied } = callRows(tenantId, registrationId, { answers });
        await repo.insertCall(row);
        if (unapplied.length > 0) {
          await repo.insertUnappliedMessages(unapplied);
        }
      });
    },

    /** Deletes the activity past the retention a batch per statement, until none is left or the job is stopped. */
    purgeExpiredActivity: async ({ repo }, now: Date, signal?: AbortSignal) => {
      const before = retentionStart(now);
      let purged = 0;
      for (const table of ['unappliedMessages', 'calls'] as const) {
        let deleted = PURGE_BATCH;
        while (deleted === PURGE_BATCH && signal?.aborted !== true) {
          deleted = table === 'calls' ? await repo.purgeCallsBefore(before, PURGE_BATCH) : await repo.purgeUnappliedMessagesBefore(before, PURGE_BATCH);
          purged += deleted;
        }
      }
      return purged;
    },

    countPushedSources: ({ repo }) => repo.countPushedSources(),

    /** XTM One and every outside source, each read as a connector: its state, its figures over the retention and its observations. */
    listPushedSources: async ({ repo }, now: Date): Promise<Array<PushedSourceSummary>> => {
      const sources = await repo.findPushedSources();
      if (sources.length === 0) {
        return [];
      }
      const [calls, observations] = await Promise.all([
        repo.findCallSummaries(sources.map((source) => source.id), retentionStart(now)),
        repo.findObservationSummaries(sources.map((source) => source.sourceType)),
      ]);
      const callsById = new Map(calls.map((row) => [row.registrationId, row]));
      const observationsBySource = new Map(observations.map((row) => [row.source, row]));
      return sources.map((source) => {
        const call = callsById.get(source.id);
        const held = observationsBySource.get(source.sourceType);
        const lastMessageAt = call?.lastMessageAt ?? held?.lastReportedAt ?? null;
        return {
          ...source,
          description: source.pushIdentity === null ? source.description : null,
          state: derivePushedSourceState({
            lastCall: call === undefined ? null : { refusedWhole: call.lastCallRefusedWhole, everyMessageRefused: call.lastCallEveryMessageRefused },
            lastMessageAt,
            now,
          }),
          lastMessageAt,
          objects: held?.open ?? 0,
          observations: held?.total ?? 0,
          acceptedInRetention: call?.accepted ?? 0,
          assetUnknownInRetention: call?.assetUnknown ?? 0,
          refusedInRetention: (call?.refused ?? 0) + (call?.refusedCalls ?? 0),
        };
      });
    },

    /**
     * The messages of a source not applied over the retention, newest first, a call refused whole as
     * one row; `cut` when a call had more of them than it keeps.
     */
    listUnappliedMessages: async ({ repo }, registrationId: string, outcome: UnappliedObservationOutcome | null, now: Date): Promise<{ rows: Array<UnappliedRow>, cut: boolean }> => {
      const since = retentionStart(now);
      const [messages, calls, cut] = await Promise.all([
        repo.findUnappliedMessages(registrationId, since, outcome, UNAPPLIED_ROWS_MAX),
        outcome === 'asset_unknown' ? [] : repo.findRefusedCalls(registrationId, since, UNAPPLIED_ROWS_MAX),
        repo.hasCutCall(registrationId, since, UNAPPLIED_MESSAGES_KEPT_PER_CALL),
      ]);
      const rows = [
        ...messages,
        ...calls.map((call): UnappliedRow => ({ id: call.id, receivedAt: call.receivedAt, messageId: null, outcome: 'call_refused', reason: call.callRefusal, sourceAssetId: null, hints: null })),
      ].sort(byNewest).slice(0, UNAPPLIED_ROWS_MAX);
      return { rows, cut };
    },
  });
