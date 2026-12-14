import type { AssetCategory } from '../supporting-assets/constants';
import { protectedFamilies } from '../crq-indicators/misconfigured-controls';

interface CapabilityRef {
  readonly id: string,
  readonly externalId: string,
  readonly name: string,
}

/** A control or layer one kind of misconfiguration counts against, through the rule naming it. */
export interface MisconfigurationTarget {
  readonly ruleId: string,
  readonly ruleName: string,
  readonly capability: CapabilityRef,
  /** The control a layer belongs to, null when the target is itself a control. */
  readonly control: CapabilityRef | null,
  /** The kind's own check measures the target, so the misconfiguration fails the asset for it rather than lowering its declaration. */
  readonly measured: boolean,
}

interface CatalogueCapability extends CapabilityRef {
  readonly parentId: string | null,
}

/** One definition the mapping decides a member of the control by, on the asset families that member protects. */
export interface CountedDefinitionTarget {
  readonly definitionId: string,
  readonly capabilityId: string,
  readonly families: ReadonlyArray<AssetCategory>,
}

/** A control and its layers, with each definition the mapping decides one of them by. */
export interface ControlCountedKinds {
  /** The control first, then its layers. */
  readonly members: ReadonlyArray<CatalogueCapability>,
  readonly targets: ReadonlyArray<CountedDefinitionTarget>,
}

/** The control and its layers, a layer's id reading the layer alone; undefined for an id the catalogue does not hold. */
export const controlMembersOf = (
  capabilities: ReadonlyArray<CatalogueCapability>,
  capabilityId: string,
): Array<CatalogueCapability> | undefined => {
  const control = capabilities.find((capability) => capability.id === capabilityId);
  return control === undefined ? undefined : [control, ...capabilities.filter((capability) => capability.parentId === capabilityId)];
};

export const countedDefinitionTargetsOf = (
  members: ReadonlyArray<CatalogueCapability>,
  deciding: ReadonlyArray<{ definitionId: string, capabilityId: string }>,
): Array<CountedDefinitionTarget> => {
  const memberById = new Map(members.map((member) => [member.id, member]));
  return deciding.flatMap(({ definitionId, capabilityId }) => {
    const member = memberById.get(capabilityId);
    return member === undefined ? [] : [{ definitionId, capabilityId, families: protectedFamilies(member.externalId) }];
  });
};

/**
 * The members whose findings a control's list shows, each on the families it protects, `capabilityId`
 * alone when it is given: the engine counts a finding only on those families.
 */
export const countedMembers = (
  members: ReadonlyArray<CatalogueCapability>,
  capabilityId: string | null,
): Array<{ capabilityId: string, families: Array<AssetCategory> }> => members
  .filter((member) => capabilityId === null || member.id === capabilityId)
  .map((member) => ({ capabilityId: member.id, families: [...protectedFamilies(member.externalId)].sort() }));

/** The members a finding of `definitionId` counts against, on an asset of `category` when it is given. */
export const countedAgainstOf = (
  targets: ReadonlyArray<CountedDefinitionTarget>,
  definitionId: string,
  category: AssetCategory | null,
): Array<string> => [...new Set(targets
  .filter((target) => target.definitionId === definitionId && (category === null || target.families.includes(category)))
  .map((target) => target.capabilityId))];
