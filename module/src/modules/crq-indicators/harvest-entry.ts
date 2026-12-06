import { newError } from '@app/utils';
import type { AttackRunWithoutInitialAccess } from './engine/attack-run-law';
import type { ScenarioEntryPath, ScenarioFraming } from '../attack-outcomes/data/attack-paths-data';
import type { SupportToPrimaryLinkRole } from '../asset-dependencies/link-roles';
import { foldToParentTechnique } from '../threat-analyses/technique-weighting';

export interface HarvestEntryChoice {
  readonly entryPath: ScenarioEntryPath,
  readonly framing: ScenarioFraming,
  /** The initial access a `chosen_initial_access` scenario names, at any grain. */
  readonly initialAccessTechniqueExternalId: string | null,
}

interface HarvestStep {
  /** The parent techniques the harvest step plays. */
  readonly techniqueExternalIds: ReadonlyArray<string>,
  /** The roles of a link to a primary asset that make its supporting asset a harvest target. */
  readonly targetLinkRoles: ReadonlyArray<SupportToPrimaryLinkRole>,
}

export interface HarvestEntry extends HarvestStep {
  readonly withoutInitialAccess?: AttackRunWithoutInitialAccess,
  readonly doorTechniqueExternalIds?: ReadonlyArray<string>,
}

/**
 * The supporting assets a harvest records the scenario's data on: those transmitting it, then those
 * storing it. A link naming no role is no target, so an unqualified dependency is never harvested.
 */
export const HARVEST_TARGET_LINK_ROLES: ReadonlyArray<SupportToPrimaryLinkRole> = ['transmits', 'stores'];

/**
 * What a harvest from a foothold on the estate records. A foothold on a host storing the data, or a read
 * of a store, reaches clear text, which Espionage prices, and the model cannot tell an encrypted store
 * from a clear one: from inside, only the traffic of the assets transmitting the data is a harvest.
 */
export const INSIDE_HARVEST_TARGET_LINK_ROLES: ReadonlyArray<SupportToPrimaryLinkRole> = ['transmits'];
export const TRAFFIC_CAPTURE_TECHNIQUES: ReadonlyArray<string> = ['T1040', 'T1557', 'T1020'];

/**
 * How the attacks of a scenario ending on a harvest reach it. With the access to the traffic assumed,
 * the capture is given whatever the entry path. Outside the perimeter, traffic is recorded on the wire,
 * to the estate's exposed data holders and to the third-party endpoints receiving the data alike, and
 * nothing of the estate contests it. Through the door or already inside, the attacker starts from a
 * foothold and captures traffic alone.
 */
export const harvestEntryOf = (
  choice: HarvestEntryChoice,
  harvestTechniqueExternalIds: ReadonlyArray<string>,
  thirdPartyEndpoints = 0,
): HarvestEntry => {
  const inside: HarvestStep = {
    techniqueExternalIds: harvestTechniqueExternalIds.filter((externalId) => TRAFFIC_CAPTURE_TECHNIQUES.includes(externalId)),
    targetLinkRoles: INSIDE_HARVEST_TARGET_LINK_ROLES,
  };
  const outside: HarvestStep = { techniqueExternalIds: harvestTechniqueExternalIds, targetLinkRoles: HARVEST_TARGET_LINK_ROLES };
  const around = (step: HarvestStep, key: AttackRunWithoutInitialAccess['key'], mode: AttackRunWithoutInitialAccess['mode']): HarvestEntry => ({
    ...step,
    withoutInitialAccess: {
      key,
      share: 1,
      techniqueExternalIds: step.techniqueExternalIds,
      mode,
      ...(mode === 'uncontested' && thirdPartyEndpoints > 0 ? { endpointsOutsideEstate: thirdPartyEndpoints } : {}),
    },
  });
  if (choice.framing === 'access_assumed') {
    return around(outside, 'access_assumed', 'given');
  }
  switch (choice.entryPath) {
    case 'any_initial_access':
      return inside;
    case 'chosen_initial_access':
      if (choice.initialAccessTechniqueExternalId === null) {
        throw newError('A scenario entering through a chosen initial access names none');
      }
      return { ...inside, doorTechniqueExternalIds: [foldToParentTechnique(choice.initialAccessTechniqueExternalId)] };
    case 'already_inside':
      return around(inside, 'already_inside', 'held_foothold');
    case 'outside_perimeter':
      return around(outside, 'outside_perimeter', 'uncontested');
  }
};

/**
 * How long the scenario's data stays sensitive: the longest lifetime of its primary assets, and forever
 * when one of them sets none or the scenario names none.
 */
export const sensitivityLifetimeOfScenario = (lifetimes: ReadonlyArray<number | null>): number | null =>
  (lifetimes.length === 0 || lifetimes.includes(null) ? null : Math.max(...lifetimes.map((lifetime) => lifetime ?? 0)));
