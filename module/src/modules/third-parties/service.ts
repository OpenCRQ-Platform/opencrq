import { newError } from '@app/utils';
import type { SupportToPrimaryLinkRole } from '../asset-dependencies/link-roles';
import type { ThirdPartyRelationship } from './constants';
import { defineService } from '../../registry';
import { requireTenantId } from '../../security';
import { THIRD_PARTY_LATEST_CLAIMS_LIMIT, THIRD_PARTY_SEARCH_LIMIT } from './constants';
import { normalizeThirdPartyDomains } from './domains';
import { InvalidThirdPartyDomainError, ThirdPartyEndpointNotFromOpenaevError, UnknownThreatIntelOrganizationError } from './errors';
import { thirdPartiesRepository } from './repository';
import { summarizeVictimClaims, victimClaimDate } from './victim-claims';

/** A blank text is no value. */
const trimmedOrNull = (value: string | null): string | null => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

const validDomains = (inputs: ReadonlyArray<string>): Array<string> => {
  const { domains, invalid } = normalizeThirdPartyDomains(inputs);
  if (invalid.length > 0) {
    throw new InvalidThirdPartyDomainError(invalid);
  }
  return domains;
};

export interface ThirdPartyFields {
  name: string,
  description: string | null,
  relationship: ThirdPartyRelationship,
  domains: ReadonlyArray<string>,
  openctiOrganizationStixId: string | null,
}

export interface ThirdPartyEndpointOfPrimaryAsset {
  thirdPartyId: string,
  thirdPartyName: string,
  supportingAssetId: string,
  supportingAssetName: string | null,
  supportingAssetDerivedName: string | null,
  roles: Array<SupportToPrimaryLinkRole>,
}

export const thirdPartiesService = defineService(
  'thirdParties',
  thirdPartiesRepository,
).implement({
  createThirdParty: async ({ atomic, eventOrigin }, values: { id: string } & ThirdPartyFields) => {
    const tenantId = requireTenantId(eventOrigin);
    const domains = validDomains(values.domains);
    const organizationStixId = trimmedOrNull(values.openctiOrganizationStixId);
    await atomic(async ({ repo }) => {
      if (organizationStixId !== null && !(await repo.findMirrorOrganizationNames(tenantId, [organizationStixId])).has(organizationStixId)) {
        throw new UnknownThreatIntelOrganizationError(organizationStixId);
      }
      await repo.insertThirdParty({
        id: values.id,
        tenantId,
        name: values.name.trim(),
        description: trimmedOrNull(values.description),
        relationship: values.relationship,
        domains,
        openctiOrganizationStixId: organizationStixId,
      });
    });
  },
  updateThirdParty: async ({ atomic, eventOrigin }, id: string, values: Partial<ThirdPartyFields>) => {
    const tenantId = requireTenantId(eventOrigin);
    const domains = values.domains === undefined ? undefined : validDomains(values.domains);
    const organizationStixId = values.openctiOrganizationStixId === undefined ? undefined : trimmedOrNull(values.openctiOrganizationStixId);
    await atomic(async ({ repo }) => {
      const current = await repo.findThirdPartyById(id);
      if (!current) {
        throw newError('Access Denied');
      }
      // A third party already matched keeps its organization when the mirror has lost it since.
      if (organizationStixId != null && organizationStixId !== current.openctiOrganizationStixId
        && !(await repo.findMirrorOrganizationNames(tenantId, [organizationStixId])).has(organizationStixId)) {
        throw new UnknownThreatIntelOrganizationError(organizationStixId);
      }
      await repo.updateThirdParty(id, {
        ...(values.name === undefined ? {} : { name: values.name.trim() }),
        ...(values.description === undefined ? {} : { description: trimmedOrNull(values.description) }),
        ...(values.relationship === undefined ? {} : { relationship: values.relationship }),
        ...(domains === undefined ? {} : { domains }),
        ...(organizationStixId === undefined ? {} : { openctiOrganizationStixId: organizationStixId }),
      });
    });
  },
  /** The endpoints and their links to primary assets stay: only the third party and its endpoint list go. */
  deleteThirdParties: async ({ repo }, ids: Array<string>) => {
    await repo.deleteThirdParties(ids);
  },

  getThirdParties: async ({ repo, eventOrigin }) => {
    const tenantId = requireTenantId(eventOrigin);
    const [rows, endpointCounts] = await Promise.all([repo.findThirdParties(), repo.countEndpointsByThirdParty()]);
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
  getThirdParty: async ({ repo, eventOrigin }, id: string) => {
    const tenantId = requireTenantId(eventOrigin);
    const row = await repo.findThirdPartyById(id);
    if (!row) {
      return null;
    }
    const stixId = row.openctiOrganizationStixId;
    const [organizationNames, hiddenEndpointCount] = await Promise.all([
      repo.findMirrorOrganizationNames(tenantId, stixId === null ? [] : [stixId]),
      repo.countHiddenEndpointsOfThirdParty(id),
    ]);
    return { ...row, organizationName: stixId === null ? null : organizationNames.get(stixId) ?? null, hiddenEndpointCount };
  },

  /** Each endpoint with the primary assets whose data it transmits or stores. */
  getThirdPartyEndpoints: async ({ repo }, thirdPartyId: string) => {
    const endpoints = await repo.findEndpointsOfThirdParty(thirdPartyId);
    const links = await repo.findDataLinksOfAssets(endpoints.map((endpoint) => endpoint.id));
    return endpoints.map((endpoint) => ({
      ...endpoint,
      dataLinks: links
        .filter((link) => link.supportingAssetId === endpoint.id)
        .map(({ supportingAssetId: _supportingAssetId, ...link }) => link),
    }));
  },
  /** Every id must be an asset the caller sees that OpenAEV reports. */
  setThirdPartyEndpoints: async ({ atomic, eventOrigin }, thirdPartyId: string, supportingAssetIds: Array<string>) => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      if (!(await repo.findThirdPartyById(thirdPartyId))) {
        throw newError('Access Denied');
      }
      const reported = await repo.findOpenaevAssetIdsAmong(supportingAssetIds);
      const refused = supportingAssetIds.filter((id) => !reported.has(id));
      if (refused.length > 0) {
        throw new ThirdPartyEndpointNotFromOpenaevError(refused);
      }
      await repo.replaceEndpoints(tenantId, thirdPartyId, [...new Set(supportingAssetIds)]);
    });
  },
  searchEndpointCandidates: async ({ repo }, search: string | null) =>
    await repo.findEndpointCandidates(trimmedOrNull(search), THIRD_PARTY_SEARCH_LIMIT),
  searchThreatIntelOrganizations: async ({ repo, eventOrigin }, search: string) => {
    const trimmed = search.trim();
    return trimmed === '' ? [] : await repo.findMirrorOrganizations(requireTenantId(eventOrigin), trimmed, THIRD_PARTY_SEARCH_LIMIT);
  },

  /**
   * The threat intelligence naming the third party's organization as a victim: the `targets`
   * relationships pointing at it, counted and dated in full, the latest listed with their threat. A
   * third party matched to no organization has none.
   */
  getThirdPartyCompromiseSignal: async ({ repo, eventOrigin }, thirdPartyId: string) => {
    const tenantId = requireTenantId(eventOrigin);
    const thirdParty = await repo.findThirdPartyById(thirdPartyId);
    const organizationStixId = thirdParty?.openctiOrganizationStixId ?? null;
    const claims = organizationStixId === null ? [] : await repo.findVictimClaims(tenantId, organizationStixId);
    const latest = claims
      .map((claim) => ({ claim, at: victimClaimDate(claim) }))
      .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0) || a.claim.stixId.localeCompare(b.claim.stixId))
      .slice(0, THIRD_PARTY_LATEST_CLAIMS_LIMIT);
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
  getThirdPartyTargetingThreats: async ({ repo, eventOrigin }, thirdPartyId: string) => {
    const tenantId = requireTenantId(eventOrigin);
    const organizationStixId = (await repo.findThirdPartyById(thirdPartyId))?.openctiOrganizationStixId ?? null;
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

  /** The third-party endpoints a harvest now, decrypt later scenario on the primary asset counts outside the perimeter. */
  getThirdPartyEndpointsOfPrimaryAsset: async ({ repo }, primaryAssetId: string): Promise<Array<ThirdPartyEndpointOfPrimaryAsset>> =>
    await repo.findThirdPartyEndpointsOfPrimaryAsset(primaryAssetId),
});
