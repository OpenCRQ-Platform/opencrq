import type { StrengthRung } from '../controls/capability/constants';
import type { InjectorCarrier, MeasuredAsset, MeasuredAssetCounts, MeasuredInjector, MeasuredReading } from '../controls/capability/measured-coverage';
import {
  carriersAcrossInjectors,
  countMeasuredCarriers,
  measuredInjectorsOf,
  measuredStrengthRung,
} from '../controls/capability/measured-coverage';

export interface MeasurableControl {
  readonly capabilityExternalId: string,
  readonly strengthRung: StrengthRung,
  readonly measured?: MeasuredAssetCounts,
}

/**
 * One control's data carriers at one verdict each, read through every injector measuring it, and
 * their counts; null for a control no injector reads.
 */
export const readMeasuredCarriers = async (
  capabilityExternalId: string,
  readCarrierVerdicts: (reading: MeasuredReading) => Promise<ReadonlyArray<InjectorCarrier>>,
  isFresh: (checkedAt: Date | null) => boolean,
): Promise<{ carriers: Array<MeasuredAsset & { supportingAssetId: string }>, counts: MeasuredAssetCounts, injectors: ReadonlyArray<MeasuredInjector> } | null> => {
  const injectors = measuredInjectorsOf(capabilityExternalId);
  if (injectors.length === 0) {
    return null;
  }
  const readings = await Promise.all(injectors.map(async (injector) => ({
    reach: injector.reach,
    carriers: await readCarrierVerdicts({ capabilityExternalId, checkName: injector.checkName }),
  })));
  const carriers = carriersAcrossInjectors(readings, isFresh);
  return { carriers, counts: countMeasuredCarriers(carriers, Math.max(...injectors.map((injector) => injector.reach))), injectors };
};

/**
 * The controls of a scenario's run with the coverage of each measured one counted on the assets
 * carrying the scenario's data, and its strength lifted by a passing check. Each measured control is
 * read once, through its own control points, and none is read when none is in the run.
 */
export const withMeasuredCoverage = async <Control extends MeasurableControl>(
  controls: ReadonlyArray<Control>,
  readCarrierVerdicts: (reading: MeasuredReading) => Promise<ReadonlyArray<InjectorCarrier>>,
  isFresh: (checkedAt: Date | null) => boolean,
): Promise<Array<Control>> => {
  const countsByControl = new Map((await Promise.all([...new Set(controls.map((control) => control.capabilityExternalId))]
    .map(async (capabilityExternalId) => [capabilityExternalId, await readMeasuredCarriers(capabilityExternalId, readCarrierVerdicts, isFresh)] as const)))
    .flatMap(([capabilityExternalId, read]) => (read === null ? [] : [[capabilityExternalId, read.counts] as const])));
  return controls.map((control) => {
    const counts = countsByControl.get(control.capabilityExternalId);
    return counts === undefined
      ? control
      : { ...control, strengthRung: measuredStrengthRung(counts, control.strengthRung), measured: counts };
  });
};
