import { newError } from '@app/utils';
import type { SupportToPrimaryLinkRole } from '../asset-dependencies/link-roles';
import { defineService } from '../../registry';
import { requireTenantId } from '../../security';
import { SUPPLIER_LATEST_CLAIMS_LIMIT, SUPPLIER_SEARCH_LIMIT } from './constants';
import { SupplierEndpointNotFromOpenaevError, UnknownThreatIntelOrganizationError } from './errors';
import { suppliersRepository } from './repository';
import { summarizeVictimClaims, victimClaimDate } from './victim-claims';

/** A blank text is no value. */
const trimmedOrNull = (value: string | null): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

export interface SupplierFields {
  name: string,
  description: string | null,
  openctiOrganizationStixId: string | null,
}

export interface SupplierEndpointOfPrimaryAsset {
  supplierId: string,
  supplierName: string,
  supportingAssetId: string,
  supportingAssetName: string | null,
  supportingAssetDerivedName: string | null,
  roles: Array<SupportToPrimaryLinkRole>,
}

export const suppliersService = defineService(
  'suppliers',
  suppliersRepository,
).implement({
  createSupplier: async ({ atomic, eventOrigin }, values: { id: string } & SupplierFields) => {
    const tenantId = requireTenantId(eventOrigin);
    const organizationStixId = trimmedOrNull(values.openctiOrganizationStixId);
    await atomic(async ({ repo }) => {
      if (organizationStixId !== null && !(await repo.findMirrorOrganizationNames(tenantId, [organizationStixId])).has(organizationStixId)) {
        throw new UnknownThreatIntelOrganizationError(organizationStixId);
      }
      await repo.insertSupplier({
        id: values.id,
        tenantId,
        name: values.name.trim(),
        description: trimmedOrNull(values.description),
        openctiOrganizationStixId: organizationStixId,
      });
    });
  },
  updateSupplier: async ({ atomic, eventOrigin }, id: string, values: Partial<SupplierFields>) => {
    const tenantId = requireTenantId(eventOrigin);
    const organizationStixId = values.openctiOrganizationStixId === undefined ? undefined : trimmedOrNull(values.openctiOrganizationStixId);
    await atomic(async ({ repo }) => {
      const current = await repo.findSupplierById(id);
      if (!current) {
        throw newError('Access Denied');
      }
      // A supplier already matched keeps its organization when the mirror has lost it since.
      if (organizationStixId != null && organizationStixId !== current.openctiOrganizationStixId
        && !(await repo.findMirrorOrganizationNames(tenantId, [organizationStixId])).has(organizationStixId)) {
        throw new UnknownThreatIntelOrganizationError(organizationStixId);
      }
      await repo.updateSupplier(id, {
        ...(values.name === undefined ? {} : { name: values.name.trim() }),
        ...(values.description === undefined ? {} : { description: trimmedOrNull(values.description) }),
        ...(organizationStixId === undefined ? {} : { openctiOrganizationStixId: organizationStixId }),
      });
    });
  },
  /** The endpoints and their links to primary assets stay: only the supplier and its endpoint list go. */
  deleteSuppliers: async ({ repo }, ids: Array<string>) => {
    await repo.deleteSuppliers(ids);
  },

  getSuppliers: async ({ repo, eventOrigin }) => {
    const tenantId = requireTenantId(eventOrigin);
    const [rows, endpointCounts] = await Promise.all([repo.findSuppliers(), repo.countEndpointsBySupplier()]);
    const organizationNames = await repo.findMirrorOrganizationNames(
      tenantId,
      rows.flatMap((row) => (row.openctiOrganizationStixId === null ? [] : [row.openctiOrganizationStixId])),
    );
    return rows.map((row) => ({
      ...row,
      organizationName: row.openctiOrganizationStixId === null ? null : organizationNames.get(row.openctiOrganizationStixId) ?? null,
      endpointCount: endpointCounts.get(row.id) ?? 0,
    }));
  },
  getSupplier: async ({ repo, eventOrigin }, id: string) => {
    const tenantId = requireTenantId(eventOrigin);
    const row = await repo.findSupplierById(id);
    if (!row) {
      return null;
    }
    const stixId = row.openctiOrganizationStixId;
    const [organizationNames, hiddenEndpointCount] = await Promise.all([
      repo.findMirrorOrganizationNames(tenantId, stixId === null ? [] : [stixId]),
      repo.countHiddenEndpointsOfSupplier(id),
    ]);
    return { ...row, organizationName: stixId === null ? null : organizationNames.get(stixId) ?? null, hiddenEndpointCount };
  },

  /** Each endpoint with the primary assets whose data it transmits or stores. */
  getSupplierEndpoints: async ({ repo }, supplierId: string) => {
    const endpoints = await repo.findEndpointsOfSupplier(supplierId);
    const links = await repo.findDataLinksOfAssets(endpoints.map((endpoint) => endpoint.id));
    return endpoints.map((endpoint) => ({
      ...endpoint,
      dataLinks: links
        .filter((link) => link.supportingAssetId === endpoint.id)
        .map(({ supportingAssetId: _supportingAssetId, ...link }) => link),
    }));
  },
  /** Every id must be an asset the caller sees that OpenAEV reports. */
  setSupplierEndpoints: async ({ atomic, eventOrigin }, supplierId: string, supportingAssetIds: Array<string>) => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      if (!(await repo.findSupplierById(supplierId))) {
        throw newError('Access Denied');
      }
      const reported = await repo.findOpenaevAssetIdsAmong(supportingAssetIds);
      const refused = supportingAssetIds.filter((id) => !reported.has(id));
      if (refused.length > 0) {
        throw new SupplierEndpointNotFromOpenaevError(refused);
      }
      await repo.replaceEndpoints(tenantId, supplierId, [...new Set(supportingAssetIds)]);
    });
  },
  searchEndpointCandidates: async ({ repo }, search: string | null) =>
    await repo.findEndpointCandidates(trimmedOrNull(search), SUPPLIER_SEARCH_LIMIT),
  searchThreatIntelOrganizations: async ({ repo, eventOrigin }, search: string) => {
    const trimmed = search.trim();
    return trimmed === '' ? [] : await repo.findMirrorOrganizations(requireTenantId(eventOrigin), trimmed, SUPPLIER_SEARCH_LIMIT);
  },

  /**
   * The threat intelligence naming the supplier's organization as a victim: the `targets`
   * relationships pointing at it, counted and dated in full, the latest listed with their threat. A
   * supplier matched to no organization has none.
   */
  getSupplierCompromiseSignal: async ({ repo, eventOrigin }, supplierId: string) => {
    const tenantId = requireTenantId(eventOrigin);
    const supplier = await repo.findSupplierById(supplierId);
    const organizationStixId = supplier?.openctiOrganizationStixId ?? null;
    const claims = organizationStixId === null ? [] : await repo.findVictimClaims(tenantId, organizationStixId);
    const latest = claims
      .map((claim) => ({ claim, at: victimClaimDate(claim) }))
      .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0) || a.claim.stixId.localeCompare(b.claim.stixId))
      .slice(0, SUPPLIER_LATEST_CLAIMS_LIMIT);
    const threats = new Map((await repo.findMirrorObjectNames(
      tenantId,
      latest.flatMap(({ claim }) => (claim.threatStixId === null ? [] : [claim.threatStixId])),
    )).map((threat) => [threat.stixId, threat]));
    const { count, firstAt, lastAt } = summarizeVictimClaims(claims);
    return {
      count,
      firstAt: firstAt?.toISOString() ?? null,
      lastAt: lastAt?.toISOString() ?? null,
      latestClaims: latest.map(({ claim, at }) => {
        const threat = claim.threatStixId === null ? undefined : threats.get(claim.threatStixId);
        return {
          stixId: claim.stixId,
          threatStixId: claim.threatStixId,
          threatName: threat?.name ?? null,
          threatType: threat?.stixType ?? null,
          at: at?.toISOString() ?? null,
        };
      }),
    };
  },

  /** `threatId` is null for a threat OpenCRQ never admitted; a threat the reader may not read is named by nothing. */
  getSupplierTargetingThreats: async ({ repo, eventOrigin }, supplierId: string) => {
    const tenantId = requireTenantId(eventOrigin);
    const organizationStixId = (await repo.findSupplierById(supplierId))?.openctiOrganizationStixId ?? null;
    if (organizationStixId === null) {
      return [];
    }
    const claims = await repo.findVictimClaims(tenantId, organizationStixId);
    const threatStixIds = claims.flatMap((claim) => (claim.threatStixId === null ? [] : [claim.threatStixId]));
    const authorStixIds = claims.flatMap((claim) => (claim.authorStixId === null ? [] : [claim.authorStixId]));
    const objects = new Map((await repo.findMirrorObjectNames(tenantId, [...threatStixIds, ...authorStixIds]))
      .map((object) => [object.stixId, object]));
    const threatIds = await repo.findThreatAnalysisIdsByStixIds(threatStixIds);
    return claims
      .map((claim) => ({ claim, at: victimClaimDate(claim) }))
      .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0) || a.claim.stixId.localeCompare(b.claim.stixId))
      .map(({ claim, at }) => {
        const threat = claim.threatStixId === null ? undefined : objects.get(claim.threatStixId);
        const threatStixId = threat === undefined ? null : threat.stixId;
        return {
          relationshipStixId: claim.stixId,
          threatStixId,
          threatId: threatStixId === null ? null : threatIds.get(threatStixId) ?? null,
          threatName: threat?.name ?? null,
          threatType: threat?.stixType ?? null,
          startAt: at?.toISOString() ?? null,
          authorName: claim.authorStixId === null ? null : objects.get(claim.authorStixId)?.name ?? null,
        };
      });
  },

  /** The name of each tenant member among `xtmSubjects`, their XTM One user ids; anyone else has none. */
  getMemberNamesByXtmSubjects: async ({ repo }, xtmSubjects: ReadonlyArray<string>) =>
    Object.fromEntries(await repo.findMemberNamesByXtmSubjects(xtmSubjects)),

  /** The supplier endpoints a harvest now, decrypt later scenario on the primary asset counts outside the perimeter. */
  getSupplierEndpointsOfPrimaryAsset: async ({ repo }, primaryAssetId: string): Promise<Array<SupplierEndpointOfPrimaryAsset>> =>
    await repo.findSupplierEndpointsOfPrimaryAsset(primaryAssetId),
});
