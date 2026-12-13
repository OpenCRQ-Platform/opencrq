import { assetEvidence, findingSourceRegistrations } from '@app/module';
import { and, eq, isNotNull } from 'drizzle-orm';
import type { db as testDb } from '../setup/db';
import type { createTestServices } from '../setup/test-context';

/**
 * Sends, on every asset holding a finding, a statement of one connector its tenant registers, dated
 * before anything was received: it closes nothing, and derives every finding of those assets again
 * from the status of its observations. A tenant registering no connector is left out.
 */
export const sendStatementsClosingNothing = async (db: typeof testDb, services: ReturnType<typeof createTestServices>) => {
  const assetsByTenant = Map.groupBy(
    await db.selectDistinct({ tenantId: assetEvidence.tenantId, assetId: assetEvidence.supportingAssetId }).from(assetEvidence),
    (row) => row.tenantId,
  );
  const connectorByTenant = new Map((await db
    .select({ tenantId: findingSourceRegistrations.tenantId, connectorId: findingSourceRegistrations.connectorId })
    .from(findingSourceRegistrations)
    .where(and(isNotNull(findingSourceRegistrations.connectorId), eq(findingSourceRegistrations.closesItself, false))))
    .map((row) => [row.tenantId, row.connectorId]));
  for (const [tenantId, rows] of assetsByTenant) {
    const connectorId = connectorByTenant.get(tenantId);
    if (connectorId === undefined || connectorId === null) {
      continue;
    }
    await services.withOrigin({ type: 'job', tenantId, jobKind: 'microsoft-graph-sync', interactive: false }).supportingAssets.applyStatement({
      connectorId,
      pairs: rows.map((row) => ({ supportingAssetId: row.assetId, scope: '' })),
      asOf: new Date(0),
      reason: 'No longer reported',
    });
  }
};
