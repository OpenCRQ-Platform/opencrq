import type { MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';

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

/** A control and its layers, with each kind an enabled misconfiguration rule counts against one of them. */
export interface ControlCountedKinds {
  /** The control first, then its layers. */
  readonly members: ReadonlyArray<CatalogueCapability>,
  readonly targets: ReadonlyArray<{ check: MisconfigurationCheck, kind: MisconfigurationKind, capabilityId: string }>,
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
  const memberIds = new Set(members.map((member) => member.id));
  const targets = rules.flatMap(({ type, enabled, capabilityId: target, misconfigurationCheck: check, misconfigurationKind: kind }) =>
    (type === 'misconfiguration' && enabled && memberIds.has(target) && check !== null && kind !== null ? [{ check, kind, capabilityId: target }] : []));
  return { members, targets };
};

/** The kinds `targets` names, each once, the kinds counted against `capabilityId` alone when it is given. */
export const countedKinds = (
  targets: ControlCountedKinds['targets'],
  capabilityId: string | null,
): Array<{ check: MisconfigurationCheck, kind: MisconfigurationKind }> => [...new Map(targets
  .filter((target) => capabilityId === null || target.capabilityId === capabilityId)
  .map(({ check, kind }) => [`${check}:${kind}`, { check, kind }])).values()];

/** The members of `targets` one kind counts against. */
export const countedAgainstOf = (
  targets: ControlCountedKinds['targets'],
  check: MisconfigurationCheck | null,
  kind: MisconfigurationKind | null,
): Array<string> => [...new Set(targets.filter((target) => target.check === check && target.kind === kind).map((target) => target.capabilityId))];
