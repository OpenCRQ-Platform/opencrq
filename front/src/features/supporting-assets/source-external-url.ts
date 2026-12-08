import type { AssetCategory } from '@app/module/client';
import { openaevLink } from '../../utils';

/** What an OpenAEV connector registered of the asset; absent for any other source. */
export interface OpenaevSourceAsset {
  openaevTenantId?: string | null,
  openaevAssetIsEndpoint?: boolean | null,
}

/**
 * Where a reported asset opens in its own connector's UI, given that connector's base URL
 * (`connectors.listConnectors`'s own `url`, resolved per tenant server-side). `null` whenever the
 * connector is not configured on the platform or the source has no known deep link — never a dead
 * link. OpenAEV gives a page to its endpoints only.
 */
export const sourceExternalUrl = (
  source: string | null,
  sourceAssetId: string,
  connectorUrl: string | null,
  categoryId: AssetCategory,
  openaev: OpenaevSourceAsset = {},
): string | null => {
  if (connectorUrl === null || source === null) {
    return null;
  }
  // A connector's base URL may or may not end with a slash, so every path below is written against a
  // base normalised to carry one.
  const base = connectorUrl.endsWith('/') ? connectorUrl : `${connectorUrl}/`;
  switch (source) {
    case 'microsoft_graph':
      if (categoryId !== 'identity') {
        return `${base}machines/v2/${sourceAssetId}/overview`;
      }
      // A directory record is keyed by its Entra object id; an account only Active Directory knows is
      // keyed `sid:…`, and Defender opens that one by its SID instead.
      return sourceAssetId.startsWith('sid:')
        ? `${base}user?sid=${encodeURIComponent(sourceAssetId.slice('sid:'.length))}&tab=overview`
        : `${base}user?aad=${encodeURIComponent(sourceAssetId)}&tab=overview`;
    case 'openaev':
      return openaev.openaevAssetIsEndpoint === true
        ? openaevLink(connectorUrl, openaev.openaevTenantId, { kind: 'endpoint', assetId: sourceAssetId })
        : null;
    default:
      return null;
  }
};
