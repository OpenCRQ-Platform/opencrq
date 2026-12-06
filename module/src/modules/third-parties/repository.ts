import { and, asc, count, eq, exists, inArray, isNull, sql } from 'drizzle-orm';
import { escapeLikePattern } from '../../db/like-pattern';
import { foldedLike, orderByFolded } from '../../db/fold-text';
import { inUuids } from '../../db/uuid-array';
import { diffRows } from '../../db/row-diff';
import { defineRepository } from '../../registry';
import { THIRD_PARTY_DATA_LINK_ROLES, THIRD_PARTY_ENDPOINT_SOURCE } from './constants';
import { thirdParties, thirdPartyAssets } from './schema';

const DATA_LINK_ROLE_ARRAY = sql.raw(`array[${THIRD_PARTY_DATA_LINK_ROLES.map((role) => `'${role}'`).join(', ')}]::text[]`);

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
const dbNow = () => sql`now()` as unknown as Date;

export const thirdPartiesRepository = defineRepository({
  insertThirdParty: ({ db }, values: typeof thirdParties.$inferInsert) =>
    db.insert(thirdParties).values([values]),
  updateThirdParty: ({ db }, id: string, values: Partial<Pick<typeof thirdParties.$inferInsert, 'name' | 'description' | 'relationship' | 'domains' | 'openctiOrganizationStixId'>>) =>
    db.update(thirdParties).set({ ...values, updatedAt: dbNow() }).where(eq(thirdParties.id, id)),
  deleteThirdParties: ({ db }, ids: Array<string>) =>
    db.delete(thirdParties).where(inArray(thirdParties.id, ids)),

  findThirdPartyById: async ({ db, views }, id: string) =>
    (await db.select({
      id: views.thirdParties.id,
      name: views.thirdParties.name,
      description: views.thirdParties.description,
      relationship: views.thirdParties.relationship,
      domains: views.thirdParties.domains,
      openctiOrganizationStixId: views.thirdParties.openctiOrganizationStixId,
    }).from(views.thirdParties).where(eq(views.thirdParties.id, id)).limit(1)).at(0),
  findThirdParties: ({ db, views }) =>
    db.select({
      id: views.thirdParties.id,
      name: views.thirdParties.name,
      description: views.thirdParties.description,
      relationship: views.thirdParties.relationship,
      domains: views.thirdParties.domains,
      openctiOrganizationStixId: views.thirdParties.openctiOrganizationStixId,
    }).from(views.thirdParties)
      .orderBy(...orderByFolded(views.thirdParties.nameFolded, views.thirdParties.name, false), asc(views.thirdParties.id)),
  /** Endpoints the reader's markings hide included: a marking hides an asset, never a count. */
  countEndpointsByThirdParty: async ({ db, views }) =>
    new Map((await db.select({ thirdPartyId: views.thirdPartyAssets.thirdPartyId, endpointCount: count() })
      .from(views.thirdPartyAssets)
      .groupBy(views.thirdPartyAssets.thirdPartyId)).map((row) => [row.thirdPartyId, row.endpointCount])),
  /** The endpoints of the third party the reader's markings hide, which no list of its endpoints shows. */
  countHiddenEndpointsOfThirdParty: async ({ db, views }, thirdPartyId: string) =>
    (await db.select({ hidden: count() }).from(views.thirdPartyAssets)
      .leftJoin(views.supportingAssets, eq(views.supportingAssets.id, views.thirdPartyAssets.supportingAssetId))
      .where(and(eq(views.thirdPartyAssets.thirdPartyId, thirdPartyId), isNull(views.supportingAssets.id))))[0].hidden,

  /** The endpoints the caller cannot read stay: the list a save starts from never showed them. */
  replaceEndpoints: async ({ db, views }, tenantId: string, thirdPartyId: string, supportingAssetIds: ReadonlyArray<string>) => {
    const held = await db.select({ supportingAssetId: views.thirdPartyAssets.supportingAssetId }).from(views.thirdPartyAssets)
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.thirdPartyAssets.supportingAssetId))
      .where(eq(views.thirdPartyAssets.thirdPartyId, thirdPartyId));
    const wanted = supportingAssetIds.map((supportingAssetId) => ({ supportingAssetId }));
    const key = (row: { supportingAssetId: string }): string => row.supportingAssetId;
    const { stale, missing } = diffRows(held, wanted, key, key);
    if (stale.length > 0) {
      await db.delete(thirdPartyAssets).where(and(
        eq(thirdPartyAssets.thirdPartyId, thirdPartyId),
        inArray(thirdPartyAssets.supportingAssetId, stale.map(key)),
      ));
    }
    if (missing.length > 0) {
      await db.insert(thirdPartyAssets).values(missing.map((row) => ({ tenantId, thirdPartyId, supportingAssetId: row.supportingAssetId })));
    }
  },

  /** The ids among `ids` of the supporting assets the caller can see that OpenAEV reports. */
  findOpenaevAssetIdsAmong: async ({ db, views }, ids: ReadonlyArray<string>) => {
    if (ids.length === 0) {
      return new Set<string>();
    }
    const found = await db.select({ id: views.supportingAssets.id }).from(views.supportingAssets)
      .where(and(
        inArray(views.supportingAssets.id, [...new Set(ids)]),
        exists(db.select({ matched: sql`1` }).from(views.supportingAssetSources)
          .innerJoin(views.integrationSettings, eq(views.integrationSettings.id, views.supportingAssetSources.connectorId))
          .where(and(
            eq(views.supportingAssetSources.supportingAssetId, views.supportingAssets.id),
            eq(views.integrationSettings.source, THIRD_PARTY_ENDPOINT_SOURCE),
          ))),
      ));
    return new Set(found.map((row) => row.id));
  },
  findEndpointCandidates: ({ db, views }, search: string | null, limit: number) =>
    db.select({
      id: views.supportingAssets.id,
      name: views.supportingAssets.name,
      derivedName: views.supportingAssets.derivedName,
      categoryId: views.supportingAssets.categoryId,
    }).from(views.supportingAssets)
      .where(and(
        exists(db.select({ matched: sql`1` }).from(views.supportingAssetSources)
          .innerJoin(views.integrationSettings, eq(views.integrationSettings.id, views.supportingAssetSources.connectorId))
          .where(and(
            eq(views.supportingAssetSources.supportingAssetId, views.supportingAssets.id),
            eq(views.integrationSettings.source, THIRD_PARTY_ENDPOINT_SOURCE),
          ))),
        search === null ? undefined : foldedLike(views.supportingAssets.displayNameFolded, search, 'contains'),
      ))
      .orderBy(...orderByFolded(views.supportingAssets.displayNameFolded, views.supportingAssets.displayName, false), asc(views.supportingAssets.id))
      .limit(limit),

  findEndpointsOfThirdParty: ({ db, views }, thirdPartyId: string) =>
    db.select({
      id: views.supportingAssets.id,
      name: views.supportingAssets.name,
      derivedName: views.supportingAssets.derivedName,
      categoryId: views.supportingAssets.categoryId,
    }).from(views.thirdPartyAssets)
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.thirdPartyAssets.supportingAssetId))
      .where(eq(views.thirdPartyAssets.thirdPartyId, thirdPartyId))
      .orderBy(...orderByFolded(views.supportingAssets.displayNameFolded, views.supportingAssets.displayName, false), asc(views.supportingAssets.id)),
  findDataLinksOfAssets: async ({ db, views }, supportingAssetIds: ReadonlyArray<string>) => {
    if (supportingAssetIds.length === 0) {
      return [];
    }
    return db.select({
      supportingAssetId: views.supportToPrimaryLinks.supportingAssetId,
      primaryAssetId: views.primaryAssets.id,
      primaryAssetName: views.primaryAssets.name,
      sensitivityLifetimeYears: views.primaryAssets.sensitivityLifetimeYears,
      organizationId: views.primaryAssets.organizationId,
      organizationName: views.organizations.name,
      roles: views.supportToPrimaryLinks.roles,
    }).from(views.supportToPrimaryLinks)
      .innerJoin(views.primaryAssets, eq(views.primaryAssets.id, views.supportToPrimaryLinks.primaryAssetId))
      .innerJoin(views.organizations, eq(views.organizations.id, views.primaryAssets.organizationId))
      .where(and(
        inUuids(views.supportToPrimaryLinks.supportingAssetId, supportingAssetIds),
        sql`${views.supportToPrimaryLinks.roles} && ${DATA_LINK_ROLE_ARRAY}`,
      ))
      .orderBy(...orderByFolded(views.primaryAssets.nameFolded, views.primaryAssets.name, false), asc(views.primaryAssets.id));
  },
  findThirdPartyEndpointsOfPrimaryAsset: ({ db, views }, primaryAssetId: string) =>
    db.select({
      thirdPartyId: views.thirdParties.id,
      thirdPartyName: views.thirdParties.name,
      supportingAssetId: views.supportingAssets.id,
      supportingAssetName: views.supportingAssets.name,
      supportingAssetDerivedName: views.supportingAssets.derivedName,
      roles: views.supportToPrimaryLinks.roles,
    }).from(views.supportToPrimaryLinks)
      .innerJoin(views.thirdPartyAssets, eq(views.thirdPartyAssets.supportingAssetId, views.supportToPrimaryLinks.supportingAssetId))
      .innerJoin(views.thirdParties, eq(views.thirdParties.id, views.thirdPartyAssets.thirdPartyId))
      .innerJoin(views.supportingAssets, eq(views.supportingAssets.id, views.thirdPartyAssets.supportingAssetId))
      .where(and(
        eq(views.supportToPrimaryLinks.primaryAssetId, primaryAssetId),
        sql`${views.supportToPrimaryLinks.roles} && ${DATA_LINK_ROLE_ARRAY}`,
      ))
      .orderBy(...orderByFolded(views.thirdParties.nameFolded, views.thirdParties.name, false), asc(views.thirdParties.id), asc(views.supportingAssets.id)),

  /**
   * The organizations of the threat intelligence mirror whose name holds `search`. The name sits in the
   * STIX body, which has no folded column: folding it costs a call per identity row of the tenant.
   */
  findMirrorOrganizations: ({ db, views }, tenantId: string, search: string, limit: number) => {
    const mirror = views.openctiStreamObjects;
    const name = sql<string>`${mirror.data}->>'name'`;
    return db.select({ stixId: mirror.stixId, name }).from(mirror)
      .where(and(
        eq(mirror.tenantId, tenantId),
        eq(mirror.stixType, 'identity'),
        isNull(mirror.deletedAt),
        sql`${mirror.data}->>'identity_class' = 'organization'`,
        sql`fold_text(${name}) like fold_text(${`%${escapeLikePattern(search)}%`})`,
      ))
      .orderBy(sql`fold_text(${name})`, asc(mirror.stixId))
      .limit(limit);
  },
  findMirrorOrganizationNames: async ({ db, views }, tenantId: string, stixIds: ReadonlyArray<string>) => {
    if (stixIds.length === 0) {
      return new Map<string, string>();
    }
    const mirror = views.openctiStreamObjects;
    const rows = await db.select({ stixId: mirror.stixId, name: sql<string | null>`${mirror.data}->>'name'` }).from(mirror)
      .where(and(
        eq(mirror.tenantId, tenantId),
        inArray(mirror.stixId, [...new Set(stixIds)]),
        eq(mirror.stixType, 'identity'),
        isNull(mirror.deletedAt),
        sql`${mirror.data}->>'identity_class' = 'organization'`,
      ));
    return new Map(rows.map((row) => [row.stixId, row.name ?? row.stixId]));
  },
  findVictimClaims: ({ db, views }, tenantId: string, organizationStixId: string) => {
    const mirror = views.openctiStreamObjects;
    return db.select({
      stixId: mirror.stixId,
      threatStixId: mirror.sourceRef,
      authorStixId: mirror.createdByRef,
      startTime: sql<string | null>`${mirror.data}->>'start_time'`,
      created: sql<string | null>`${mirror.data}->>'created'`,
    }).from(mirror)
      .where(and(
        eq(mirror.tenantId, tenantId),
        eq(mirror.targetRef, organizationStixId),
        eq(mirror.relationshipType, 'targets'),
        isNull(mirror.deletedAt),
      ));
  },
  findMirrorObjectNames: async ({ db, views }, tenantId: string, stixIds: ReadonlyArray<string>) => {
    if (stixIds.length === 0) {
      return [];
    }
    const mirror = views.openctiStreamObjects;
    return db.select({ stixId: mirror.stixId, stixType: mirror.stixType, name: sql<string | null>`${mirror.data}->>'name'` }).from(mirror)
      .where(and(eq(mirror.tenantId, tenantId), inArray(mirror.stixId, [...new Set(stixIds)]), isNull(mirror.deletedAt)));
  },
  findThreatAnalysisIdsByStixIds: async ({ db, views }, stixIds: ReadonlyArray<string>) => {
    if (stixIds.length === 0) {
      return new Map<string, string>();
    }
    const rows = await db.select({ id: views.threatAnalyses.id, stixId: views.threatAnalyses.stixId }).from(views.threatAnalyses)
      .where(inArray(views.threatAnalyses.stixId, [...new Set(stixIds)]));
    return new Map(rows.map((row) => [row.stixId, row.id]));
  },
  findMemberNamesByXtmSubjects: async ({ db, views }, xtmSubjects: ReadonlyArray<string>) => {
    if (xtmSubjects.length === 0) {
      return new Map<string, string>();
    }
    const rows = await db.select({ xtmSubject: views.users.xtmSubject, name: views.users.name, email: views.users.email }).from(views.users)
      .where(inArray(views.users.xtmSubject, [...new Set(xtmSubjects)]));
    return new Map(rows.flatMap((row) => (row.xtmSubject === null ? [] : [[row.xtmSubject, row.name ?? row.email] as const])));
  },
});
