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
