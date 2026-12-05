import type { SupportToPrimaryLinkRole } from '@app/module/client';
import { SUPPORT_TO_PRIMARY_LINK_ROLES } from '@app/module/client';

interface EndpointDataLink {
  primaryAssetId: string,
  primaryAssetName: string,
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
