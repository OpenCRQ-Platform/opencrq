import { and, eq, isNotNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { RepositoryContext } from '../../registry';
import { inUuids } from '../../db/uuid-array';
import { ASSET_CRITICALITY_SEVERITY, ASSET_CRITICALITY_VALUES } from '../supporting-assets/constants';

/** A rank inlined as an integer literal: bound as a parameter, Postgres types it text and `greatest` refuses to compare it with a number. */
const rank = (value: number): SQL => sql.raw(String(Math.trunc(value)));

/** A derived level read as an `ASSET_CRITICALITY_SEVERITY` rank by name, an empty one giving -1. */
const derivedLevelRank = (column: PgColumn): SQL => sql`case ${column}
  when 'low' then ${rank(ASSET_CRITICALITY_SEVERITY.low)}
  when 'medium' then ${rank(ASSET_CRITICALITY_SEVERITY.medium)}
  when 'high' then ${rank(ASSET_CRITICALITY_SEVERITY.high)}
  when 'very_high' then ${rank(ASSET_CRITICALITY_SEVERITY.very_high)}
  else -1 end`;

const declaredCriticalityRank = (column: PgColumn): SQL =>
  sql`case ${column} ${sql.join(ASSET_CRITICALITY_VALUES.map((band) => sql`when ${band} then ${rank(ASSET_CRITICALITY_SEVERITY[band])}`), sql` `)} end`;

/**
 * The rank of the criticality an asset reads as, the highest of its declared one and `derivedRank`:
 * `retainedCriticalityOfLevel` in SQL, pinned to it by the list sort cases of the `derived-criticality.test.ts` integration test.
 * `greatest` skips a null rank, an asset none of whose links passes a level.
 */
export const retainedCriticalityRank = (declared: PgColumn, derivedRank: SQL | SQL.Aliased): SQL<number> =>
  sql<number>`greatest(${declaredCriticalityRank(declared)}, ${derivedRank})`;

/**
 * The rank of the highest level the direct links of the asset in `supportingAssetId` pass, null when
 * none passes one, correlated on that column of the caller's query.
 */
export const derivedCriticalityRank = (views: RepositoryContext['views'], supportingAssetId: PgColumn): SQL<number | null> => {
  const reach = views.primaryAssetReach;
  return sql<number | null>`(
    select nullif(max(greatest(${derivedLevelRank(reach.derivedAvailability)}, ${derivedLevelRank(reach.derivedIntegrity)}, ${derivedLevelRank(reach.derivedConfidentiality)}, ${derivedLevelRank(reach.derivedTraceability)})), -1)
    from ${reach}
    where ${reach.supportingAssetId} = ${supportingAssetId}
      and ${reach.depth} = 0
  )`;
};

/**
 * Per supporting asset, the rank of the highest level its direct links pass, as a subquery to join
 * once: an asset none of whose links passes a level has no row.
 */
export const derivedCriticalityRanks = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>) => {
  const reach = views.primaryAssetReach;
  return db.select({
    supportingAssetId: reach.supportingAssetId,
    rank: sql<number>`max(greatest(${derivedLevelRank(reach.derivedAvailability)}, ${derivedLevelRank(reach.derivedIntegrity)}, ${derivedLevelRank(reach.derivedConfidentiality)}, ${derivedLevelRank(reach.derivedTraceability)}))`.as('derived_criticality_rank'),
  })
    .from(reach)
    .where(and(
      eq(reach.depth, 0),
      or(isNotNull(reach.derivedAvailability), isNotNull(reach.derivedIntegrity), isNotNull(reach.derivedConfidentiality), isNotNull(reach.derivedTraceability)),
    ))
    .groupBy(reach.supportingAssetId)
    .as('derived_criticality_ranks');
};

/** Every direct link of these assets to a primary asset that passes a level, with the levels the reach job derived. */
export const selectDerivedLevels = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, supportingAssetIds: ReadonlyArray<string>) => {
  const reach = views.primaryAssetReach;
  return db.select({
    supportingAssetId: reach.supportingAssetId,
    primaryAssetId: reach.primaryAssetId,
    primaryAssetName: views.primaryAssets.name,
    roles: views.supportToPrimaryLinks.roles,
    availability: reach.derivedAvailability,
    integrity: reach.derivedIntegrity,
    confidentiality: reach.derivedConfidentiality,
    traceability: reach.derivedTraceability,
  })
    .from(reach)
    .innerJoin(views.primaryAssets, eq(views.primaryAssets.id, reach.primaryAssetId))
    .innerJoin(views.supportToPrimaryLinks, and(
      eq(views.supportToPrimaryLinks.primaryAssetId, reach.primaryAssetId),
      eq(views.supportToPrimaryLinks.supportingAssetId, reach.supportingAssetId),
    ))
    .where(and(
      inUuids(reach.supportingAssetId, supportingAssetIds),
      eq(reach.depth, 0),
      or(isNotNull(reach.derivedAvailability), isNotNull(reach.derivedIntegrity), isNotNull(reach.derivedConfidentiality), isNotNull(reach.derivedTraceability)),
    ));
};
