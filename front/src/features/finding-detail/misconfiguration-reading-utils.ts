import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { ExternalFindingLinks } from '../supporting-assets/connectors-utils';
import { buildLinks } from '../supporting-assets/connectors-utils';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type FixAssetScenarioRow = RouterOutputs['crqIndicators']['getFixAssetGains'][number];
export type MisconfigurationTarget = RouterOutputs['measurementRules']['getMisconfigurationTargets'][number];

// The injector opens each line with the endpoint it tested, an IPv6 host in brackets: `host:443: ...`.
const LEADING_ENDPOINT = /^(?:\[[^\]]+\]|[^\s:[\]]+):\d{1,5}:\s*/;

/** What the test said about the asset, without the endpoint it opens with, which the page names apart. */
export const testReadingOf = (reason: string): string => reason.replace(LEADING_ENDPOINT, '').trim();

/**
 * What fixing a misconfiguration is worth over every scenario whose data its asset carries: the sum
 * of the shares priced, else the one reading the scenarios agree on, `none` when no scenario prices a
 * fix of this asset at all.
 */
export type FixGainTotal =
  | { state: 'amount', mean: number, scenarios: number }
  | { state: 'zero' | 'none-failing' | 'not-computed' | 'none' };

export const fixGainTotalOf = (rows: ReadonlyArray<Pick<FixAssetScenarioRow, 'gain'>>): FixGainTotal => {
  const priced = rows.flatMap(({ gain }) => (gain.state === 'amount' ? [gain.mean] : []));
  if (priced.length > 0) {
    return { state: 'amount', mean: priced.reduce((sum, mean) => sum + mean, 0), scenarios: priced.length };
  }
  const states = new Set(rows.map(({ gain }) => gain.state));
  if (states.has('zero')) {
    return { state: 'zero' };
  }
  if (states.has('none-failing')) {
    return { state: 'none-failing' };
  }
  return states.has('no-ale') || states.has('not-computed') ? { state: 'not-computed' } : { state: 'none' };
};

interface TestedFinding {
  sourceScenarioId: string | null,
  sourceSimulationId: string | null,
  sourceInjectId: string | null,
  sources: ReadonlyArray<{ source: string | null, sourceFindingId: string | null, externalReference: string | null, openaevTenantId: string | null }>,
}

/** The OpenAEV objects of the test behind a finding, read from its first source. */
export const testLinksOf = (finding: TestedFinding, openaevUrl: string | null): ExternalFindingLinks => {
  // Sources come back oldest-first, so the one read does not change between two identical requests.
  const primarySource = finding.sources.at(0) ?? null;
  return buildLinks({
    connectorSource: primarySource?.source ?? null,
    sourceScenarioId: finding.sourceScenarioId,
    sourceSimulationId: finding.sourceSimulationId,
    sourceInjectId: finding.sourceInjectId,
    sourceFindingId: primarySource?.sourceFindingId ?? null,
    externalReference: primarySource?.externalReference ?? null,
    openaevUrl,
    openaevTenantId: primarySource?.openaevTenantId ?? null,
  });
};

/** The most precise OpenAEV object the test can be opened at: the inject, then what it ran in. */
export const testLinkOf = (links: ExternalFindingLinks): string | null =>
  links.inject ?? links.simulation ?? links.scenario ?? links.finding ?? null;

/** Where the test is launched again: its scenario, else the simulation, else the atomic testing itself. */
export const rerunLinkOf = (links: ExternalFindingLinks): string | null =>
  links.scenario ?? links.simulation ?? links.inject ?? null;
