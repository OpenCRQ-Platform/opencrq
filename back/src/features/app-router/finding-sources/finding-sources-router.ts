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
  registerOutsideSource: securityProcedure
    .input(z.object({ sourceType: z.string().regex(FINDING_SOURCE_TYPE_PATTERN), closesItself: z.boolean() }))
    .output(z.object({ id: z.string(), serviceAccountId: z.string(), plainToken: z.string() }))
    .mutation(({ input, ctx: { services, origin } }) => withConflictOn(
      FindingSourceTypeRefusedError,
      () => services.withOrigin(origin).findingSources.registerOutsideSource(input),
    )),
  deleteOutsideSource: securityProcedure
    .input(z.object({ id: z.uuid() }))
    .output(z.void())
    .mutation(({ input, ctx: { services, origin } }) => withNotFoundOn(
      FindingSourceNotFoundError,
      () => services.withOrigin(origin).findingSources.deleteOutsideSource(input.id),
    )),
});
