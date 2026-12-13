import { FINDING_SOURCE_TYPE_PATTERN, FindingSourceNotFoundError, FindingSourceTypeRefusedError, PUSHED_SOURCE_STATES, UNAPPLIED_OBSERVATION_OUTCOME_VALUES } from '@app/module';
import type { PushedSourceSummary } from '@app/module';
import { z } from 'zod';
import type { TenantSecurityProcedure } from '../app-router-router';
import { router } from '../../../trpc';
import { withConflictOn, withNotFoundOn } from '../structured-error-conflict';

const DESCRIPTION_MAX_LENGTH = 500;

const DescriptionSchema = z.string().trim().max(DESCRIPTION_MAX_LENGTH).transform((value) => (value === '' ? null : value)).nullable();

const PushedSourceSchema = z.object({
  id: z.string(),
  sourceType: z.string(),
  pushIdentity: z.enum(['xtm_one']).nullable(),
  closesItself: z.boolean(),
  description: z.string().nullable(),
  createdAt: z.string(),
  state: z.enum(PUSHED_SOURCE_STATES),
  lastMessageAt: z.string().nullable(),
  objects: z.number(),
  observations: z.number(),
  acceptedInRetention: z.number(),
  assetUnknownInRetention: z.number(),
  refusedInRetention: z.number(),
});

/** The live token of an outside source, by its public prefix only: the token itself is shown once, at its creation. */
const TokenSchema = z.object({ tokenId: z.string(), createdAt: z.string().nullable(), lastUsedAt: z.string().nullable() });

const serialise = ({ serviceAccountId: _serviceAccountId, ...source }: PushedSourceSummary): z.infer<typeof PushedSourceSchema> => ({
  ...source,
  createdAt: source.createdAt.toISOString(),
  lastMessageAt: source.lastMessageAt?.toISOString() ?? null,
});

const PlainTokenSchema = z.object({ plainToken: z.string() });

export const findingSourcesRouter = (securityProcedure: TenantSecurityProcedure) => router({
  // bounded-by: the tenant's outside sources, which a security manager registers by hand
  listOutsideSources: securityProcedure
    .output(z.array(z.object({
      id: z.string(),
      sourceType: z.string(),
      closesItself: z.boolean(),
      serviceAccountId: z.string().nullable(),
      createdAt: z.string(),
    })))
    .query(async ({ ctx: { services, origin } }) => (await services.withOrigin(origin).findingSources.listOutsideSources())
      .map((source) => ({ ...source, createdAt: source.createdAt.toISOString() }))),
  // bounded-by: the tenant's pushed sources, XTM One and the outside sources a security manager registers by hand
  listPushedSources: securityProcedure
    .output(z.array(PushedSourceSchema))
    .query(async ({ ctx: { services, origin } }) => (await services.withOrigin(origin).findingSources.listPushedSources(new Date())).map(serialise)),
  getPushedSource: securityProcedure
    .input(z.object({ sourceType: z.string().max(64) }))
    .output(PushedSourceSchema.extend({ token: TokenSchema.nullable() }).nullable())
    .query(async ({ input, ctx: { services, origin } }) => {
      const scoped = services.withOrigin(origin);
      const source = (await scoped.findingSources.listPushedSources(new Date())).find((row) => row.sourceType === input.sourceType);
      if (source === undefined) {
        return null;
      }
      const live = source.pushIdentity === null && source.serviceAccountId !== null
        ? (await scoped.serviceAccountTokens.listTokens(source.serviceAccountId)).find((token) => token.revokedAt === null)
        : undefined;
      return {
        ...serialise(source),
        token: live === undefined
          ? null
          : { tokenId: live.tokenId, createdAt: live.createdAt?.toISOString() ?? null, lastUsedAt: live.lastUsedAt?.toISOString() ?? null },
      };
    }),
  // bounded-by: the newest 100 messages not applied over the 7 days kept
  listUnappliedMessages: securityProcedure
    .input(z.object({ registrationId: z.uuid(), outcome: z.enum(UNAPPLIED_OBSERVATION_OUTCOME_VALUES).nullable() }))
    .output(z.object({
      rows: z.array(z.object({
        id: z.string(),
        receivedAt: z.string(),
        messageId: z.string().nullable(),
        outcome: z.enum([...UNAPPLIED_OBSERVATION_OUTCOME_VALUES, 'call_refused']),
        reason: z.string().nullable(),
        sourceAssetId: z.string().nullable(),
        hints: z.string().nullable(),
      })),
      cut: z.boolean(),
    }))
    .query(async ({ input, ctx: { services, origin } }) => {
      const { rows, cut } = await services.withOrigin(origin).findingSources.listUnappliedMessages(input.registrationId, input.outcome, new Date());
      return { rows: rows.map((row) => ({ ...row, receivedAt: row.receivedAt.toISOString() })), cut };
    }),
  /** Answers the account's token, which is never shown again. */
  registerOutsideSource: securityProcedure
    .input(z.object({ sourceType: z.string().regex(FINDING_SOURCE_TYPE_PATTERN), closesItself: z.boolean(), description: DescriptionSchema.optional() }))
    .output(z.object({ id: z.string(), serviceAccountId: z.string(), plainToken: z.string() }))
    .mutation(({ input, ctx: { services, origin } }) => withConflictOn(
      FindingSourceTypeRefusedError,
      () => services.withOrigin(origin).findingSources.registerOutsideSource(input),
    )),
  updateOutsideSource: securityProcedure
    .input(z.object({ id: z.uuid(), description: DescriptionSchema, closesItself: z.boolean() }))
    .output(z.void())
    .mutation(({ input: { id, ...values }, ctx: { services, origin } }) => withNotFoundOn(
      FindingSourceNotFoundError,
      () => services.withOrigin(origin).findingSources.updateOutsideSource(id, values),
    )),
  /** Answers the new token, which is never shown again. */
  rotateOutsideSourceToken: securityProcedure
    .input(z.object({ id: z.uuid() }))
    .output(PlainTokenSchema)
    .mutation(({ input, ctx: { services, origin } }) => withNotFoundOn(
      FindingSourceNotFoundError,
      () => services.withOrigin(origin).findingSources.rotateOutsideSourceToken(input.id),
    )),
  revokeOutsideSourceToken: securityProcedure
    .input(z.object({ id: z.uuid() }))
    .output(z.void())
    .mutation(({ input, ctx: { services, origin } }) => withNotFoundOn(
      FindingSourceNotFoundError,
      () => services.withOrigin(origin).findingSources.revokeOutsideSourceToken(input.id),
    )),
  deleteOutsideSource: securityProcedure
    .input(z.object({ id: z.uuid() }))
    .output(z.void())
    .mutation(({ input, ctx: { services, origin } }) => withNotFoundOn(
      FindingSourceNotFoundError,
      () => services.withOrigin(origin).findingSources.deleteOutsideSource(input.id),
    )),
});
