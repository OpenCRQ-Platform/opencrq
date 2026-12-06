import type { MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';
import type { MisconfigurationRuleTarget } from '../control-points/misconfiguration-rules';
import { targetsOfKind } from '../control-points/misconfiguration-rules';
import { measuredCheckOf } from '../controls/capability/measured-coverage';

/**
 * What one misconfiguration counts against, as its "fix this asset" what-if reads it: the control or
 * layer its own check measures, which has a lever per failing asset, else another control it lowers,
 * else nothing.
 */
export type MisconfigurationCounting =
  | { readonly state: 'measured', readonly capabilityExternalId: string, readonly controlName: string }
  | { readonly state: 'not-measured', readonly controlName: string }
  | { readonly state: 'no-rule' };

export const misconfigurationCountingOf = (
  rules: ReadonlyArray<MisconfigurationRuleTarget & { capabilityName: string }>,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
): MisconfigurationCounting => {
  const targets = targetsOfKind(rules, check, kind);
  const measured = targets.find((target) => measuredCheckOf(target.capabilityExternalId) === check);
  if (measured !== undefined) {
    return { state: 'measured', capabilityExternalId: measured.capabilityExternalId, controlName: measured.capabilityName };
  }
  const other = targets.at(0);
  return other === undefined ? { state: 'no-rule' } : { state: 'not-measured', controlName: other.capabilityName };
};
