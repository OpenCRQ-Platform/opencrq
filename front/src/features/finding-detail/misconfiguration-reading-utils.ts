import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { ExternalFindingLinks } from '../supporting-assets/connectors-utils';
import { buildLinks } from '../supporting-assets/connectors-utils';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type MisconfigurationTarget = RouterOutputs['measurementRules']['getMisconfigurationTargets'][number];
export type CheckRun = RouterOutputs['supportingAssets']['listEvidenceRuns'][number];

export type CheckRunReading = 'first-failed' | 'first-passed' | 'failed' | 'failed-again' | 'passed' | 'passed-again';

/**
 * Each run read against the one before it, in the order given, newest first. The oldest run reads as
 * the first only when `complete` says no older run was left out.
 */
export const checkRunReadings = (runs: ReadonlyArray<Pick<CheckRun, 'isExposed'>>, complete: boolean): Array<CheckRunReading> =>
  runs.map((run, index) => {
    const previous = runs.at(index + 1);
    if (previous === undefined) {
      if (complete) {
        return run.isExposed ? 'first-failed' : 'first-passed';
      }
      return run.isExposed ? 'failed' : 'passed';
    }
    if (run.isExposed) {
      return previous.isExposed ? 'failed-again' : 'failed';
    }
    return previous.isExposed ? 'passed' : 'passed-again';
  });

/**
 * The sentence of the latest test: the reason of the source that tested last, whose message wrote
 * the latest run. Of sources tested at the same instant, the first given stands.
 */
export const latestReasonOf = (sources: ReadonlyArray<{ reason: string | null, evaluatedAt: Date | string | null, lastSeenAt: Date | string | null }>): string | null => {
  const testedAt = (source: typeof sources[number]) => {
    const at = source.evaluatedAt ?? source.lastSeenAt;
    return at === null ? -Infinity : new Date(at).getTime();
  };
  const latest = sources.reduce<typeof sources[number] | null>((found, source) => (found === null || testedAt(source) > testedAt(found) ? source : found), null);
  return latest?.reason ?? null;
};

interface TestedFinding {
  misconfigurationCheck: string | null,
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
    subSource: finding.misconfigurationCheck,
  });
};

/** The most precise OpenAEV object the test can be opened at: the inject, then what it ran in. */
export const testLinkOf = (links: ExternalFindingLinks): string | null =>
  links.inject ?? links.simulation ?? links.scenario ?? links.finding ?? null;

/** Where the test is launched again: its scenario, else the simulation, else the atomic testing itself. */
export const rerunLinkOf = (links: ExternalFindingLinks): string | null =>
  links.scenario ?? links.simulation ?? links.inject ?? null;
