import type { MisconfigurationCheck, SupportToPrimaryLinkRole } from '@app/module/client';
import { SUPPORT_TO_PRIMARY_LINK_ROLES } from '@app/module/client';

interface EndpointDataLink {
  primaryAssetId: string,
  primaryAssetName: string,
  sensitivityLifetimeYears: number | null,
  organizationId: string,
  organizationName: string,
  roles: Array<SupportToPrimaryLinkRole>,
}

interface EndpointWithDataLinks {
  id: string,
  name: string | null,
  derivedName: string | null,
  dataLinks: Array<EndpointDataLink>,
}

export interface ReceivedPrimaryAsset {
  id: string,
  name: string,
  sensitivityLifetimeYears: number | null,
  organizationId: string,
  organizationName: string,
  roles: Array<SupportToPrimaryLinkRole>,
  endpoints: Array<{ id: string, name: string | null, derivedName: string | null }>,
}

/**
 * The primary assets whose data reaches the supplier, each once with every role any of its endpoints
 * holds, in the order the endpoints list them.
 */
export const receivedPrimaryAssets = (endpoints: ReadonlyArray<EndpointWithDataLinks>): Array<ReceivedPrimaryAsset> => {
  const byId = new Map<string, ReceivedPrimaryAsset>();
  for (const endpoint of endpoints) {
    for (const link of endpoint.dataLinks) {
      const received = byId.get(link.primaryAssetId) ?? {
        id: link.primaryAssetId,
        name: link.primaryAssetName,
        sensitivityLifetimeYears: link.sensitivityLifetimeYears,
        organizationId: link.organizationId,
        organizationName: link.organizationName,
        roles: [],
        endpoints: [],
      };
      received.roles = SUPPORT_TO_PRIMARY_LINK_ROLES.filter((role) => received.roles.includes(role) || link.roles.includes(role));
      if (!received.endpoints.some((known) => known.id === endpoint.id)) {
        received.endpoints.push({ id: endpoint.id, name: endpoint.name, derivedName: endpoint.derivedName });
      }
      byId.set(link.primaryAssetId, received);
    }
  }
  return [...byId.values()];
};

interface CheckedEndpoint {
  checks: Array<{ checkName: string, counted: { verdict: 'passed' | 'failed', checkedAt: Date | string } | null }>,
}

export const POST_QUANTUM_CHECK: MisconfigurationCheck = 'tls-pqc';

/**
 * The endpoints the check counts as failed, with the date of that failure: the verdict the "ask the
 * supplier" lever is priced on, a later skip leaving it standing.
 */
export const failingEndpoints = <Endpoint extends CheckedEndpoint>(
  endpoints: ReadonlyArray<Endpoint>, checkName: string,
): Array<{ endpoint: Endpoint, failedAt: Date | string }> => endpoints.flatMap((endpoint) => {
  const counted = endpoint.checks.find((check) => check.checkName === checkName)?.counted;
  return counted?.verdict === 'failed' ? [{ endpoint, failedAt: counted.checkedAt }] : [];
});
