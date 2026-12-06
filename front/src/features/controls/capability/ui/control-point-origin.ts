import { t } from '@lingui/core/macro';

/** How a control point came to measure its control or layer: a person, or the rule that matched it. */
export const controlPointOriginLabel = (point: { origin: 'manual' | 'rule', rule: { name: string } | null }): string => {
  if (point.origin === 'manual' || point.rule === null) {
    return t`By hand`;
  }
  const ruleName = point.rule.name;
  return t`Rule: ${ruleName}`;
};
