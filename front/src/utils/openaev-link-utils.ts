import { TESTED_MISCONFIGURATION_CHECK } from '@app/module/client';

/** An OpenAEV object a link opens, by the ids OpenAEV gave it. */
export type OpenaevObject =
  | { kind: 'endpoint', assetId: string }
  /** Any asset kind (a repository, a package, a web application...), on OpenAEV's generic asset page. */
  | { kind: 'asset', assetId: string }
  | { kind: 'scenario', scenarioId: string }
  | { kind: 'simulation', simulationId: string }
  /**
   * An atomic testing when `simulationId` is null, else the inject within its simulation, on its
   * Findings tab when `findingsTab`: OpenAEV mounts that tab only for an inject whose contract has a
   * payload or whose type it lists, and answers "page not found" for any other.
   */
  | { kind: 'inject', injectId: string, simulationId: string | null, findingsTab: boolean }
  | { kind: 'finding', findingId: string };

const pathOf = (object: OpenaevObject): string => {
  switch (object.kind) {
    case 'endpoint':
      return `admin/assets/endpoints/${encodeURIComponent(object.assetId)}`;
    case 'asset':
      return `admin/assets/${encodeURIComponent(object.assetId)}`;
    case 'scenario':
      return `admin/scenarios/${encodeURIComponent(object.scenarioId)}`;
    case 'simulation':
      return `admin/simulations/${encodeURIComponent(object.simulationId)}`;
    case 'inject': {
      const page = object.simulationId === null
        ? `admin/atomic_testings/${encodeURIComponent(object.injectId)}`
        : `admin/simulations/${encodeURIComponent(object.simulationId)}/injects/${encodeURIComponent(object.injectId)}`;
      return object.findingsTab ? `${page}/findings` : page;
    }
    case 'finding':
      return 'admin/findings';
  }
};

/**
 * Where `object` opens in OpenAEV, in the OpenAEV tenant `openaevTenantId` it was synchronised from:
 * OpenAEV's router takes the tenant as the first segment of its path, and a link without one opens
 * in whichever tenant the reader last used. `null` when OpenAEV is not configured or its URL is not
 * one, never a dead link.
 */
export const openaevLink = (
  baseUrl: string | null | undefined,
  openaevTenantId: string | null | undefined,
  object: OpenaevObject,
): string | null => {
  const trimmed = baseUrl?.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    // Appended to the platform's own path, so an OpenAEV served under a base path keeps it.
    const tenantSegment = openaevTenantId ? `/${encodeURIComponent(openaevTenantId)}` : '';
    url.pathname = `${url.pathname.replace(/\/$/, '')}${tenantSegment}/${pathOf(object)}`;
    url.search = '';
    url.hash = '';
    if (object.kind === 'finding') {
      url.searchParams.set('open', object.findingId);
    }
    return url.toString();
  } catch {
    return null;
  }
};

/** What a post-quantum TLS check verdict says about the test that produced it. */
export interface CheckVerdictTest {
  injectId: string,
  simulationId: string | null,
  openaevAssetId: string,
  openaevTenantId: string | null,
  openaevAssetIsEndpoint: boolean,
  /** A relaunch deletes the inject it replaces. */
  injectGone: boolean,
}

/** Whether OpenAEV gives the inject of a result reported under `subSource` a Findings tab: the post-quantum TLS check's has none. */
export const injectHasFindingsTab = (subSource: string | null | undefined): boolean => subSource !== TESTED_MISCONFIGURATION_CHECK;

/**
 * The OpenAEV test a check verdict comes from, or the asset it is about once that test is gone.
 * `null` when the test is gone and the asset has no page of its own in OpenAEV.
 */
export const checkVerdictTestLink = (baseUrl: string | null | undefined, verdict: CheckVerdictTest): string | null => {
  if (!verdict.injectGone) {
    return openaevLink(baseUrl, verdict.openaevTenantId, { kind: 'inject', injectId: verdict.injectId, simulationId: verdict.simulationId, findingsTab: false });
  }
  return verdict.openaevAssetIsEndpoint
    ? openaevLink(baseUrl, verdict.openaevTenantId, { kind: 'endpoint', assetId: verdict.openaevAssetId })
    : null;
};
