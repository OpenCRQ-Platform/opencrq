import { FINDING_SOURCE_TYPE_PATTERN, FindingSourceNotFoundError, FindingSourceTypeRefusedError } from '@app/module';
import { z } from 'zod';
import type { TenantSecurityProcedure } from '../app-router-router';
import { router } from '../../../trpc';
import { withConflictOn, withNotFoundOn } from '../structured-error-conflict';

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
  /** Answers the account's token, which is never shown again. */
  // eslint-disable-next-line app/no-unused-router-endpoint -- API clients call it to register an external connector; no screen does
  registerOutsideSource: securityProcedure
    .input(z.object({ sourceType: z.string().regex(FINDING_SOURCE_TYPE_PATTERN), closesItself: z.boolean() }))
    .output(z.object({ id: z.string(), serviceAccountId: z.string(), plainToken: z.string() }))
    .mutation(({ input, ctx: { services, origin } }) => withConflictOn(
      FindingSourceTypeRefusedError,
      () => services.withOrigin(origin).findingSources.registerOutsideSource(input),
    )),
  // eslint-disable-next-line app/no-unused-router-endpoint -- API clients call it to delete an external connector; no screen does
  deleteOutsideSource: securityProcedure
    .input(z.object({ id: z.uuid() }))
    .output(z.void())
    .mutation(({ input, ctx: { services, origin } }) => withNotFoundOn(
      FindingSourceNotFoundError,
      () => services.withOrigin(origin).findingSources.deleteOutsideSource(input.id),
    )),
});
