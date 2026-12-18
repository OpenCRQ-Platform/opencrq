import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import { sourceLinkOf } from '../../utils';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type MisconfigurationTarget = RouterOutputs['measurementRules']['getMisconfigurationTargets'][number];
export type CheckRun = RouterOutputs['supportingAssets']['listEvidenceRuns'][number];

export type CheckRunReading =
  | 'first-failed' | 'first-passed' | 'first-undetermined'
  | 'failed' | 'failed-again' | 'passed' | 'passed-again'
  | 'undetermined' | 'undetermined-again';

/** What a run found: a defect, nothing, or no way to tell. */
export type CheckResult = 'failed' | 'undetermined' | 'passed';
type RunResult = CheckResult;

/** A run that could not tell has no verdict: its `isExposed` is null. */
export const runResultOf = ({ isExposed }: Pick<CheckRun, 'isExposed'>): RunResult => {
  if (isExposed === null) {
    return 'undetermined';
  }
  return isExposed ? 'failed' : 'passed';
};

/**
 * Each run read against the one before it, in the order given, newest first. The oldest run reads as
 * the first only when `complete` says no older run was left out.
 */
export const checkRunReadings = (runs: ReadonlyArray<Pick<CheckRun, 'isExposed'>>, complete: boolean): Array<CheckRunReading> =>
  runs.map((run, index): CheckRunReading => {
    const result = runResultOf(run);
    const previous = runs.at(index + 1);
    if (previous === undefined) {
      if (complete) {
        return `first-${result}`;
      }
      return result;
    }
    if (result === 'passed') {
      return runResultOf(previous) === 'passed' ? 'passed-again' : 'passed';
    }
    return runResultOf(previous) === result ? `${result}-again` : result;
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
