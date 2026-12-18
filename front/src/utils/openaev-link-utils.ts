import { openaevLink } from '@app/utils';
import { sourceLinkOf } from './source-link-utils';

export type { OpenaevObject } from '@app/utils';
export { openaevLink } from '@app/utils';

/** What a post-quantum TLS check verdict says about the test that produced it. */
export interface CheckVerdictTest {
  /** Where the verdict's result opens at its source. */
  link: string | null,
  openaevAssetId: string,
  openaevTenantId: string | null,
  openaevAssetIsEndpoint: boolean,
  /** A relaunch deletes the inject it replaces. */
  injectGone: boolean,
}

/**
 * The result a check verdict comes from at its source, or the OpenAEV asset it is about once that
 * test is gone. `null` when the test is gone and the asset has no page of its own in OpenAEV.
 */
export const checkVerdictTestLink = (baseUrl: string | null | undefined, verdict: CheckVerdictTest): string | null => {
  if (!verdict.injectGone) {
    return sourceLinkOf(verdict.link);
  }
  return verdict.openaevAssetIsEndpoint
    ? openaevLink(baseUrl, verdict.openaevTenantId, { kind: 'endpoint', assetId: verdict.openaevAssetId })
    : null;
};
