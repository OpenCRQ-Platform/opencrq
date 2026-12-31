import type { JobHandler } from '@app/module';
import { allServiceDefinitions, createServices } from '@app/module';
import { dbEngine } from '../../engines/db';
import { createLogger } from '../../utils/logger';

const { logTrace } = createLogger({ feature: 'withdrawn-assets-purge' });

export const withdrawnAssetsPurgeHandler: JobHandler = async (ctx) => {
  const services = createServices([...allServiceDefinitions], dbEngine.db)
    .withOrigin({ type: 'job', tenantId: ctx.tenantId, jobKind: ctx.kind, interactive: ctx.interactive });
  const assetsPurged = await services.supportingAssets.purgeWithdrawnPushLeftovers(ctx.signal);
  logTrace('Assets left behind by an XTM One withdrawal purged', { tenantId: ctx.tenantId, assetsPurged });
};
