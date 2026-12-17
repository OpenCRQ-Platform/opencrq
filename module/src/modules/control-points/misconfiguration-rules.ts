import type { AssetCategory } from '../supporting-assets/constants';
import type { MappingOriginRef } from './definition-mapping';
import { protectedFamilies } from '../crq-indicators/misconfigured-controls';

interface CapabilityRef {
  readonly id: string,
  readonly externalId: string,
  readonly name: string,
}

/** A control or layer the mapping of a misconfiguration's definition decides, with what asserts it. */
export interface MisconfigurationTarget {
  readonly capability: CapabilityRef,
  /** The control a layer belongs to, null when the target is itself a control. */
  readonly control: CapabilityRef | null,
  /** The definition measures the target, so the misconfiguration fails the asset for it rather than lowering its declaration. */
  readonly measured: boolean,
  /** The asset families the target protects: a finding on any other counts for nothing. */
  readonly families: Array<AssetCategory>,
  readonly origins: Array<MappingOriginRef>,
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

/** The members whose findings a control's list shows, `capabilityId` alone when it is given. */
export const countedMembers = (
  members: ReadonlyArray<CatalogueCapability>,
  capabilityId: string | null,
): Array<{ capabilityId: string }> => members
  .filter((member) => capabilityId === null || member.id === capabilityId)
  .map((member) => ({ capabilityId: member.id }));

/** The members a finding of `definitionId` counts against, on an asset of `category` when it is given. */
export const countedAgainstOf = (
  targets: ReadonlyArray<CountedDefinitionTarget>,
  definitionId: string,
  category: AssetCategory | null,
): Array<string> => [...new Set(targets
  .filter((target) => target.definitionId === definitionId && (category === null || target.families.includes(category)))
  .map((target) => target.capabilityId))];

/**
 * One target per control or layer the deciding mapping rows name, the targets measured first, then in
 * the catalogue's order; a capability the catalogue does not hold is left out.
 */
export const misconfigurationTargetsOf = (
  capabilities: ReadonlyArray<CatalogueCapability>,
  rows: ReadonlyArray<MappingOriginRef & { capabilityId: string, measures: boolean }>,
): Array<MisconfigurationTarget> => {
  const capabilityById = new Map(capabilities.map((capability) => [capability.id, capability]));
  const position = new Map(capabilities.map((capability, index) => [capability.id, index]));
  const refOf = ({ id, externalId, name }: CapabilityRef): CapabilityRef => ({ id, externalId, name });
  return [...Map.groupBy(rows, (row) => row.capabilityId)].flatMap(([capabilityId, asserted]): Array<MisconfigurationTarget> => {
    const capability = capabilityById.get(capabilityId);
    if (capability === undefined) {
      return [];
    }
    const control = capability.parentId === null ? undefined : capabilityById.get(capability.parentId);
    return [{
      capability: refOf(capability),
      control: control === undefined ? null : refOf(control),
      measured: asserted.some((row) => row.measures),
      families: [...protectedFamilies(capability.externalId)].sort(),
      origins: [...new Map(asserted.map(({ kind, ruleId, ruleName, ruleMode, source }) => [`${kind}:${ruleId ?? source}`, { kind, ruleId, ruleName, ruleMode, source }])).values()],
    }];
  }).sort((one, other) => Number(other.measured) - Number(one.measured)
    || (position.get(one.capability.id) ?? 0) - (position.get(other.capability.id) ?? 0));
};
