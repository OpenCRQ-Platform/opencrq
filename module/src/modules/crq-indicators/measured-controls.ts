import type { StrengthRung } from '../controls/capability/constants';
import type { MeasuredAssetCounts, MeasuredAssetVerdict } from '../controls/capability/measured-coverage';
import type { OpenaevCheckName } from '../openaev-connector/schema';
import { countMeasuredAssets, measuredCheckOf, measuredStrengthRung } from '../controls/capability/measured-coverage';

export interface MeasurableControl {
  readonly capabilityExternalId: string,
  readonly strengthRung: StrengthRung,
  readonly measured?: MeasuredAssetCounts,
}

/**
 * The controls of a scenario's run with the coverage of each measured one counted on the assets
 * carrying the scenario's data, and its strength lifted by a passing check. A check is read once
 * whatever the number of controls it measures, and not at all when none is in the run.
 */
export const withMeasuredCoverage = async <Control extends MeasurableControl>(
  controls: ReadonlyArray<Control>,
  readCarrierVerdicts: (checkName: OpenaevCheckName) => Promise<ReadonlyArray<{ readonly verdict: MeasuredAssetVerdict }>>,
): Promise<Array<Control>> => {
  const checks = [...new Set(controls.flatMap((control) => measuredCheckOf(control.capabilityExternalId) ?? []))];
  const countsByCheck = new Map(await Promise.all(checks.map(async (checkName) =>
    [checkName, countMeasuredAssets((await readCarrierVerdicts(checkName)).map((row) => row.verdict))] as const)));
  return controls.map((control) => {
    const checkName = measuredCheckOf(control.capabilityExternalId);
    const counts = checkName === null ? undefined : countsByCheck.get(checkName);
    return counts === undefined
      ? control
      : { ...control, strengthRung: measuredStrengthRung(counts, control.strengthRung), measured: counts };
  });
};
