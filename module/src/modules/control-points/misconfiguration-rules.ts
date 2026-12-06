import type { MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';

/** An enabled misconfiguration rule, as its readers apply it. */
export interface MisconfigurationRuleTarget {
  readonly check: MisconfigurationCheck,
  readonly kind: MisconfigurationKind,
  readonly capabilityId: string,
  readonly capabilityExternalId: string,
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
