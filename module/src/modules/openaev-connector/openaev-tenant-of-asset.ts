import { and, asc, eq, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';

/**
 * The OpenAEV tenant a supporting asset was synchronised from, as a scalar subquery correlated on
 * `supportingAssetId` (and on `connectorId` when given): the tenant of its OpenAEV source first seen.
 * `null` for an asset no OpenAEV connector registers.
 */
export const openaevTenantOfAsset = (
  { db, views }: Pick<RepositoryContext, 'db' | 'views'>,
  supportingAssetId: AnyColumn | SQL.Aliased<string>,
  connectorId?: AnyColumn,
): SQL<string | null> => {
  const sources = views.supportingAssetSources;
  const assets = views.openaevAssets;
  const first = db
    .select({ openaevTenantId: assets.openaevTenantId })
    .from(sources)
    .innerJoin(assets, and(eq(assets.connectorId, sources.connectorId), eq(assets.sourceAssetId, sources.sourceAssetId)))
    .where(and(
      sql`${sources.supportingAssetId} = ${supportingAssetId}`,
      ...(connectorId === undefined ? [] : [sql`${sources.connectorId} = ${connectorId}`]),
    ))
    .orderBy(asc(sources.firstSeenAt), asc(sources.id))
    .limit(1);
  return sql<string | null>`(${first})`;
};
