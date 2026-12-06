import type { CheckVerdict } from '../openaev-connector/schema';

/** One verdict a simulation gave an asset; an asset two injects or two OpenAEV assets reached has several. */
export interface RunVerdict {
  simulationId: string,
  supportingAssetId: string,
  verdict: CheckVerdict,
  checkedAt: Date,
}

/** What one simulation of a control point found, each asset counted once. */
export interface ControlPointRunSummary {
  simulationId: string,
  /** When its last check finished. */
  ranAt: Date,
  assets: number,
  passed: number,
  failed: number,
  skipped: number,
}

/**
 * The verdict of an asset within one run: one failure fails it, since one harvestable flow is
 * enough, then one pass passes it; an asset the run only skipped stays skipped.
 */
export const assetVerdictInRun = (verdicts: ReadonlyArray<CheckVerdict>): CheckVerdict => {
  if (verdicts.includes('failed')) {
    return 'failed';
  }
  return verdicts.includes('passed') ? 'passed' : 'skipped';
};

/** The runs the verdicts come from, newest first. */
export const controlPointRunsOf = (verdicts: ReadonlyArray<RunVerdict>): Array<ControlPointRunSummary> =>
  [...Map.groupBy(verdicts, (row) => row.simulationId)].map(([simulationId, rows]): ControlPointRunSummary => {
    const byAsset = Map.groupBy(rows, (row) => row.supportingAssetId);
    const counts = { passed: 0, failed: 0, skipped: 0 };
    for (const assetRows of byAsset.values()) {
      counts[assetVerdictInRun(assetRows.map((row) => row.verdict))] += 1;
    }
    return {
      simulationId,
      ranAt: new Date(Math.max(...rows.map((row) => row.checkedAt.getTime()))),
      assets: byAsset.size,
      ...counts,
    };
  }).sort((one, other) => other.ranAt.getTime() - one.ranAt.getTime() || one.simulationId.localeCompare(other.simulationId));
