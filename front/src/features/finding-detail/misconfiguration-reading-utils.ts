import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import { openaevLink, sourceLinkOf } from '../../utils';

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

/** The result of a test at its source: the link of the first source that carries a web address. */
export const testLinkOf = (sources: ReadonlyArray<{ link: string | null }>): string | null =>
  sources.reduce<string | null>((found, source) => found ?? sourceLinkOf(source.link), null);

/**
 * Where the test is launched again: its OpenAEV scenario, which is the campaign of the finding.
 * The scenario's tenant is not known here, so OpenAEV opens it in the tenant its reader last used.
 */
export const rerunLinkOf = (openaevUrl: string | null, scenarioId: string | null): string | null =>
  scenarioId === null ? null : openaevLink(openaevUrl, null, { kind: 'scenario', scenarioId });
