import type { CheckVerdictTest } from '../../utils';
import { checkVerdictTestLink, openaevLink } from '../../utils';
import { POST_QUANTUM_CHECK } from './third-parties-utils';

interface SourcedEndpoint {
  openaevAsset: { assetId: string, openaevTenantId: string, isEndpoint: boolean } | null,
  checks: Array<CheckVerdictTest & { checkName: string, checkedAt: Date | string }>,
}

export interface EndpointSourceLinks {
  asset: string | null,
  test: { href: string, checkedAt: Date | string } | null,
}

/**
 * An endpoint's links to OpenAEV: its asset, and the test behind its latest post-quantum TLS check
 * verdict. A relaunched test no longer exists and leaves the asset link alone.
 */
export const endpointSourceLinks = (openaevUrl: string | null | undefined, endpoint: SourcedEndpoint | undefined): EndpointSourceLinks => {
  const own = endpoint?.openaevAsset;
  const asset = own?.isEndpoint === true
    ? openaevLink(openaevUrl, own.openaevTenantId, { kind: 'endpoint', assetId: own.assetId })
    : null;
  const check = endpoint?.checks.find((entry) => entry.checkName === POST_QUANTUM_CHECK);
  if (check === undefined) {
    return { asset, test: null };
  }
  const href = checkVerdictTestLink(openaevUrl, check);
  if (check.injectGone) {
    return { asset: asset ?? href, test: null };
  }
  return { asset, test: href === null ? null : { href, checkedAt: check.checkedAt } };
};
