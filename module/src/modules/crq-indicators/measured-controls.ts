import type { StrengthRung } from '../controls/capability/constants';
import type { MeasuredAsset, MeasuredAssetCounts, MeasuredReading } from '../controls/capability/measured-coverage';
import { countMeasuredCarriers, measuredCheckOf, measuredStrengthRung } from '../controls/capability/measured-coverage';

export interface MeasurableControl {
  readonly capabilityExternalId: string,
  readonly strengthRung: StrengthRung,
  readonly measured?: MeasuredAssetCounts,
}

/**
 * The controls of a scenario's run with the coverage of each measured one counted on the assets
 * carrying the scenario's data, and its strength lifted by a passing check. Each measured control is
 * read once, through its own control points, and none is read when none is in the run.
 */
export const withMeasuredCoverage = async <Control extends MeasurableControl>(
  controls: ReadonlyArray<Control>,
  readCarrierVerdicts: (reading: MeasuredReading) => Promise<ReadonlyArray<MeasuredAsset>>,
): Promise<Array<Control>> => {
  const readings = [...new Set(controls.map((control) => control.capabilityExternalId))]
    .flatMap((capabilityExternalId) => {
      const checkName = measuredCheckOf(capabilityExternalId);
      return checkName === null ? [] : [{ capabilityExternalId, checkName }];
    });
  const countsByControl = new Map(await Promise.all(readings.map(async (reading) =>
    [reading.capabilityExternalId, countMeasuredCarriers(await readCarrierVerdicts(reading))] as const)));
  return controls.map((control) => {
    const counts = countsByControl.get(control.capabilityExternalId);
    return counts === undefined
      ? control
      : { ...control, strengthRung: measuredStrengthRung(counts, control.strengthRung), measured: counts };
  });
};
