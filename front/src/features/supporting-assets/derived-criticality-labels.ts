import type { DerivedCriterion, DerivedCriterionOrigin, DerivedCriticality } from '@app/module/client';
import { plural, t } from '@lingui/core/macro';
import { formatList } from '../../utils';
import { getLinkRoleLabel } from '../asset-dependencies/link-role-labels';
import { securityCriterionLabel } from '../primary-assets/primary-asset-fields-labels';

/** "Payroll (Stores)": the primary asset and the roles of its link that pass the level. */
export const derivedOriginLabel = (origin: DerivedCriterionOrigin): string => {
  const primaryAsset = origin.primaryAssetName;
  const roles = formatList(origin.roles.map(getLinkRoleLabel));
  return t`${primaryAsset} (${roles})`;
};

/** How many origins a line names before the others fold into a count. */
export const NAMED_ORIGINS = 3;

/** "Payroll (Stores), Billing (Processes) and 4 others", the full list being for a hint. */
export const derivedOriginsLabel = (origins: ReadonlyArray<DerivedCriterionOrigin>): string => {
  const named = formatList(origins.slice(0, NAMED_ORIGINS).map(derivedOriginLabel));
  const count = origins.length - NAMED_ORIGINS;
  if (count <= 0) {
    return named;
  }
  return plural(count, { one: `${named} and # other`, other: `${named} and # others` });
};

/** Where the criterion that gives the derived criticality comes from, its first origin named. */
export const derivedCriticalityHint = (derived: DerivedCriticality): string | null => {
  const entry: DerivedCriterion | undefined = derived.criteria.find((candidate) => candidate.criterion === derived.criterion);
  const [first, ...others] = entry?.origins ?? [];
  if (entry === undefined || first === undefined) {
    return null;
  }
  const criterion = securityCriterionLabel(entry.criterion);
  const origin = derivedOriginLabel(first);
  if (others.length === 0) {
    return t`Derived: ${criterion} of ${origin}.`;
  }
  const count = others.length;
  return plural(count, {
    one: `Derived: ${criterion} of ${origin} and # other primary asset.`,
    other: `Derived: ${criterion} of ${origin} and # other primary assets.`,
  });
};
