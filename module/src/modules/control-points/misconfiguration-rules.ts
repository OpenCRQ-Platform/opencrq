import type { AssetCategory, MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';
import { protectedFamilies } from '../crq-indicators/misconfigured-controls';

/** An enabled misconfiguration rule, as its readers apply it. */
export interface MisconfigurationRuleTarget {
  readonly check: MisconfigurationCheck,
  readonly kind: MisconfigurationKind,
  readonly capabilityId: string,
  readonly capabilityExternalId: string,
}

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

/** The kinds of `check` the rules count against any of the controls or layers named. */
export const kindsCountedAgainst = (
  rules: ReadonlyArray<MisconfigurationRuleTarget>,
  check: MisconfigurationCheck,
  capabilityExternalIds: ReadonlyArray<string>,
): Set<MisconfigurationKind> => new Set(rules
  .filter((rule) => rule.check === check && capabilityExternalIds.includes(rule.capabilityExternalId))
  .map((rule) => rule.kind));

/** The controls and layers one kind of `check` counts against, none when no rule attaches it. */
export const targetsOfKind = <Rule extends MisconfigurationRuleTarget>(
  rules: ReadonlyArray<Rule>,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
): Array<Rule> => rules.filter((rule) => rule.check === check && rule.kind === kind);

interface CatalogueCapability extends CapabilityRef {
  readonly parentId: string | null,
}

interface RuleRow {
  readonly type: string,
  readonly enabled: boolean,
  readonly capabilityId: string,
  readonly misconfigurationCheck: MisconfigurationCheck | null,
  readonly misconfigurationKind: MisconfigurationKind | null,
}

/** One kind a rule counts against a member of the control, on the asset families that member protects. */
export interface CountedKindTarget {
  readonly check: MisconfigurationCheck,
  readonly kind: MisconfigurationKind,
  readonly capabilityId: string,
  readonly families: ReadonlyArray<AssetCategory>,
}

/** A control and its layers, with each kind an enabled misconfiguration rule counts against one of them. */
export interface ControlCountedKinds {
  /** The control first, then its layers. */
  readonly members: ReadonlyArray<CatalogueCapability>,
  readonly targets: ReadonlyArray<CountedKindTarget>,
}

/** Undefined for an id the catalogue does not hold; a layer's id reads the layer alone. */
export const countedKindsOfControl = (
  rules: ReadonlyArray<RuleRow>,
  capabilities: ReadonlyArray<CatalogueCapability>,
  capabilityId: string,
): ControlCountedKinds | undefined => {
  const control = capabilities.find((capability) => capability.id === capabilityId);
  if (control === undefined) {
    return undefined;
  }
  const members = [control, ...capabilities.filter((capability) => capability.parentId === capabilityId)];
  const memberById = new Map(members.map((member) => [member.id, member]));
  const targets = rules.flatMap(({ type, enabled, capabilityId: target, misconfigurationCheck: check, misconfigurationKind: kind }) => {
    const member = memberById.get(target);
    return type === 'misconfiguration' && enabled && member !== undefined && check !== null && kind !== null
      ? [{ check, kind, capabilityId: target, families: protectedFamilies(member.externalId) }]
      : [];
  });
  return { members, targets };
};

/**
 * The kinds `targets` names, each once with the families any of its members protects, those counted
 * against `capabilityId` alone when it is given: the engine counts a kind only on those families.
 */
export const countedKinds = (
  targets: ReadonlyArray<CountedKindTarget>,
  capabilityId: string | null,
): Array<{ check: MisconfigurationCheck, kind: MisconfigurationKind, families: Array<AssetCategory> }> => {
  const byKind = new Map<string, { check: MisconfigurationCheck, kind: MisconfigurationKind, families: Set<AssetCategory> }>();
  for (const target of targets.filter((candidate) => capabilityId === null || candidate.capabilityId === capabilityId)) {
    const held = byKind.get(`${target.check}:${target.kind}`) ?? { check: target.check, kind: target.kind, families: new Set<AssetCategory>() };
    target.families.forEach((family) => held.families.add(family));
    byKind.set(`${target.check}:${target.kind}`, held);
  }
  return [...byKind.values()].map(({ families, ...kind }) => ({ ...kind, families: [...families].sort() }));
};

/** The members one kind counts against, on an asset of `category` when it is given. */
export const countedAgainstOf = (
  targets: ReadonlyArray<CountedKindTarget>,
  check: MisconfigurationCheck | null,
  kind: MisconfigurationKind | null,
  category: AssetCategory | null,
): Array<string> => [...new Set(targets
  .filter((target) => target.check === check && target.kind === kind && (category === null || target.families.includes(category)))
  .map((target) => target.capabilityId))];
