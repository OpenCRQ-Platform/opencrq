import type { StrengthRung } from '../controls/capability/constants';
import type { MeasuredAsset, MeasuredAssetCounts, MeasuredCarrierReading } from '../controls/capability/measured-coverage';
import type { MeasuredControl } from '../control-points/check-runs';
import { countedCarriers, countMeasuredCarriers, measuredStrengthRung } from '../controls/capability/measured-coverage';

export interface MeasurableControl {
  readonly capabilityExternalId: string,
  readonly strengthRung: StrengthRung,
  readonly measured?: MeasuredAssetCounts,
}

/** One measured control's data carriers at the verdict each counts at, and their counts. */
export const readMeasuredCarriers = async (
  measured: MeasuredControl,
  readCarrierVerdicts: (capabilityExternalId: string) => Promise<ReadonlyArray<MeasuredCarrierReading>>,
): Promise<{ carriers: Array<MeasuredAsset & { supportingAssetId: string }>, counts: MeasuredAssetCounts }> => {
  const carriers = countedCarriers(await readCarrierVerdicts(measured.capabilityExternalId));
  return { carriers, counts: countMeasuredCarriers(carriers, measured.reach) };
};

/**
 * The controls of a scenario's run with the coverage of each one a mapping measures counted on the
 * assets carrying the scenario's data, and its strength lifted by a passing check. Each measured
 * control is read once, and none is read when none is in the run.
 */
export const withMeasuredCoverage = async <Control extends MeasurableControl>(
  controls: ReadonlyArray<Control>,
  measuredControls: ReadonlyArray<MeasuredControl>,
  readCarrierVerdicts: (capabilityExternalId: string) => Promise<ReadonlyArray<MeasuredCarrierReading>>,
): Promise<Array<Control>> => {
  const inRun = new Set(controls.map((control) => control.capabilityExternalId));
  const countsByControl = new Map(await Promise.all(measuredControls
    .filter((measured) => inRun.has(measured.capabilityExternalId))
    .map(async (measured) => [measured.capabilityExternalId, (await readMeasuredCarriers(measured, readCarrierVerdicts)).counts] as const)));
  return controls.map((control) => {
    const counts = countsByControl.get(control.capabilityExternalId);
    return counts === undefined
      ? control
      : { ...control, strengthRung: measuredStrengthRung(counts, control.strengthRung), measured: counts };
  });
};
