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

export interface HarvestEntry {
  readonly withoutInitialAccess?: AttackRunWithoutInitialAccess,
  readonly doorTechniqueExternalIds?: ReadonlyArray<string>,
}

/**
 * How the attacks of a scenario ending on a harvest reach it. With the access to the traffic assumed,
 * the capture is given whatever the entry path. Outside the perimeter, traffic is recorded on the wire,
 * to the estate's exposed data holders and to the supplier endpoints receiving the data alike, and
 * nothing of the estate contests it. Already inside, the attacker starts from a foothold.
 */
export const harvestEntryOf = (
  choice: HarvestEntryChoice,
  harvestTechniqueExternalIds: ReadonlyArray<string>,
  supplierEndpoints = 0,
): HarvestEntry => {
  const around = (key: AttackRunWithoutInitialAccess['key'], mode: AttackRunWithoutInitialAccess['mode']): HarvestEntry => ({
    withoutInitialAccess: {
      key,
      share: 1,
      techniqueExternalIds: harvestTechniqueExternalIds,
      mode,
      ...(mode === 'uncontested' && supplierEndpoints > 0 ? { endpointsOutsideEstate: supplierEndpoints } : {}),
    },
  });
  if (choice.framing === 'access_assumed') {
    return around('access_assumed', 'given');
  }
  switch (choice.entryPath) {
    case 'any_initial_access':
      return {};
    case 'chosen_initial_access':
      if (choice.initialAccessTechniqueExternalId === null) {
        throw newError('A scenario entering through a chosen initial access names none');
      }
      return { doorTechniqueExternalIds: [foldToParentTechnique(choice.initialAccessTechniqueExternalId)] };
    case 'already_inside':
      return around('already_inside', 'held_foothold');
    case 'outside_perimeter':
      return around('outside_perimeter', 'uncontested');
  }
};

/**
 * The supporting assets a harvest records the scenario's data on: those transmitting it, then those
 * storing it. A link naming no role is no target, so an unqualified dependency is never harvested.
 */
export const HARVEST_TARGET_LINK_ROLES: ReadonlyArray<SupportToPrimaryLinkRole> = ['transmits', 'stores'];

/**
 * How long the scenario's data stays sensitive: the longest lifetime of its primary assets, and forever
 * when one of them sets none or the scenario names none.
 */
export const sensitivityLifetimeOfScenario = (lifetimes: ReadonlyArray<number | null>): number | null =>
  (lifetimes.length === 0 || lifetimes.includes(null) ? null : Math.max(...lifetimes.map((lifetime) => lifetime ?? 0)));
