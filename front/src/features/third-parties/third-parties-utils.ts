import type { MisconfigurationCheck, SupportToPrimaryLinkRole } from '@app/module/client';
import { SUPPORT_TO_PRIMARY_LINK_ROLES } from '@app/module/client';

const THIRD_PARTY_TABS = ['overview', 'endpoints', 'received-data', 'threat-intelligence', 'xtm-one'] as const;

type ThirdPartyTab = typeof THIRD_PARTY_TABS[number];

const isThirdPartyTab = (segment: string): segment is ThirdPartyTab => (THIRD_PARTY_TABS as ReadonlyArray<string>).includes(segment);

/**
 * Reads what follows `/suppliers/` in a link to the pages' former address: a third party's id, then
 * one of its tabs. A tab this page does not have opens the third party itself.
 */
export const formerThirdPartyAddress = (splat: string | undefined): { thirdPartyId: string | null, tab: ThirdPartyTab | null } => {
  const [thirdPartyId = '', tab = ''] = (splat ?? '').split('/').filter((segment) => segment !== '');
  return { thirdPartyId: thirdPartyId === '' ? null : thirdPartyId, tab: isThirdPartyTab(tab) ? tab : null };
};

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
 * The primary assets whose data reaches the third party, each once with every role any of its endpoints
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
 * third party" lever is priced on, a later skip leaving it standing.
 */
export const failingEndpoints = <Endpoint extends CheckedEndpoint>(
  endpoints: ReadonlyArray<Endpoint>, checkName: string,
): Array<{ endpoint: Endpoint, failedAt: Date | string }> => endpoints.flatMap((endpoint) => {
  const counted = endpoint.checks.find((check) => check.checkName === checkName)?.counted;
  return counted?.verdict === 'failed' ? [{ endpoint, failedAt: counted.checkedAt }] : [];
});

interface TalliedEndpoint {
  checks: Array<{ checkName: string, counted: { verdict: 'passed' | 'failed' } | null }>,
}

/** How many endpoints the check counts as failed, out of those it counts at all: one only ever skipped is untested. */
export const checkTally = (endpoints: ReadonlyArray<TalliedEndpoint>, checkName: string): { failed: number, tested: number } => {
  const counted = endpoints.flatMap((endpoint) => {
    const verdict = endpoint.checks.find((check) => check.checkName === checkName)?.counted?.verdict;
    return verdict === undefined ? [] : [verdict];
  });
  return { failed: counted.filter((verdict) => verdict === 'failed').length, tested: counted.length };
};

export const longestSensitivityLifetime = (received: ReadonlyArray<{ sensitivityLifetimeYears: number | null }>): number | null =>
  received.reduce<number | null>((longest, { sensitivityLifetimeYears: years }) =>
    (years !== null && (longest === null || years > longest) ? years : longest), null);

/** The levers list one row per scenario and measured control: a scenario counts once. */
export const distinctScenarioCount = (scenarios: ReadonlyArray<{ id: string }>): number => new Set(scenarios.map(({ id }) => id)).size;

/**
 * The products a third party's page reads: OpenAEV for its endpoints and their verdicts, OpenCTI once it
 * is matched to an organization, XTM One once it holds a case on its endpoints.
 */
export const thirdPartySources = (
  endpointCount: number,
  openctiOrganizationStixId: string | null,
  xtmOneCaseCount: number,
): Array<'openaev' | 'opencti' | 'xtmone'> => [
  ...(endpointCount > 0 ? ['openaev' as const] : []),
  ...(openctiOrganizationStixId === null ? [] : ['opencti' as const]),
  ...(xtmOneCaseCount > 0 ? ['xtmone' as const] : []),
];

/** Each read asks XTM One once per endpoint name: the header and the tab share it rather than ask again on every mount or focus. */
export const CTEM_CASES_STALE_TIME_MS = 60_000;

/** XTM One's case states a case is still worked in. */
const OPEN_CASE_STATES: ReadonlySet<string> = new Set(['new', 'analyzing', 'waiting_decision', 'remediating', 'validating']);

export const isOpenCase = (state: string): boolean => OPEN_CASE_STATES.has(state);

export const openCaseCount = (cases: ReadonlyArray<{ state: string }>): number => cases.filter((found) => isOpenCase(found.state)).length;
