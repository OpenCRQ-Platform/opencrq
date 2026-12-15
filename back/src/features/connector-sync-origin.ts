import type { ConnectorOrigin, JobContext } from '@app/module';
import { NonRetryableError } from '@app/module';
import { z } from 'zod';

const connectorSyncPayloadSchema = z.object({ serviceAccountId: z.string().min(1) });

/**
 * The origin a connector's sync writes under: the service account its payload names, read when the
 * run starts. A payload naming none is refused for good, since every write of the sync names that account.
 */
export const connectorSyncOrigin = (ctx: Pick<JobContext<Record<string, unknown>>, 'payload' | 'tenantId' | 'kind' | 'interactive'>): ConnectorOrigin => {
  const parsed = connectorSyncPayloadSchema.safeParse(ctx.payload);
  if (!parsed.success) {
    throw new NonRetryableError(`A ${ctx.kind} run syncs under the service account of its connector, and its payload names none`);
  }
  return { type: 'connector', serviceAccountId: parsed.data.serviceAccountId, tenantId: ctx.tenantId, job: { jobKind: ctx.kind, interactive: ctx.interactive } };
};
