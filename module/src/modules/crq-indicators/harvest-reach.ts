import type { ScenarioEntryPath, ScenarioFraming } from '../attack-outcomes/data/attack-paths-data';
import type { UnknownExposureCountsAs } from '../attack-surfaces/entry-applicability';
import type { SupportingAssetExposure } from '../supporting-assets/schema';
import { isEffectivelyExposed } from '../attack-surfaces/entry-applicability';

export interface HarvestCarrierExposure {
  exposure: SupportingAssetExposure,
  /** The third parties whose endpoint the asset is, none for the tenant's own asset. */
  thirdPartyIds: ReadonlyArray<string>,
}

/**
 * Whether a harvest outside the perimeter has no data carrier to record traffic on: the full chain
 * outside the perimeter plays only on the estate's carriers that are effectively internet-facing and
 * on the third parties' endpoints, so with none of them its run blocks every attack and prices nothing.
 */
export const outsideHarvestReachesNoCarrier = (
  scenario: { entryPath: ScenarioEntryPath, framing: ScenarioFraming },
  carriers: ReadonlyArray<HarvestCarrierExposure>,
  unknownExposureCountsAs: UnknownExposureCountsAs,
): boolean =>
  scenario.framing === 'full_chain'
  && scenario.entryPath === 'outside_perimeter'
  && !carriers.some((carrier) => carrier.thirdPartyIds.length > 0 || isEffectivelyExposed(carrier.exposure, unknownExposureCountsAs));

/**
 * The tenant's own data carriers whose exposure the reader should set: those of unknown exposure,
 * and every one not internet-facing when the harvest outside the perimeter reaches none.
 */
export const carriersToExpose = <T extends HarvestCarrierExposure>(
  carriers: ReadonlyArray<T>,
  reachesNoCarrier: boolean,
): Array<T> => carriers.filter((carrier) => carrier.thirdPartyIds.length === 0
  && (carrier.exposure === 'unknown' || (reachesNoCarrier && carrier.exposure !== 'internet_facing')));
