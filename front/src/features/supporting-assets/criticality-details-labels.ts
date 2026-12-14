import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { CriticalityLiftIdentity, DerivedCriterionOrigin, RetainedCriticalityOrigin } from '@app/module/client';
import type { inferRouterOutputs } from '@trpc/server';
import { XTM_ONE_REPORTING_SOURCE } from '@app/module/client';
import { plural, t } from '@lingui/core/macro';
import { assetNameText } from '../../utils/asset-name-utils';
import { formatDate, formatList, getAssetCriticalityLabel } from '../../utils';
import { getLinkRoleLabel } from '../asset-dependencies/link-role-labels';
import { getConnectorNameBySource } from '../integrations';

/** The criticality details as the client receives them, dates serialized. */
export type CriticalityDetailsView = NonNullable<inferRouterOutputs<TRPCRouter>['supportingAssets']['getCriticalityDetails']>;

export const retainedOriginLabel = (origin: RetainedCriticalityOrigin): string => {
  switch (origin) {
    case 'declared': return t`Declared`;
    case 'business_context': return t`Business context, higher than the declared one`;
    case 'technical_relations': return t`Technical relations, higher than the declared one`;
  }
};

export const declaredOriginLabel = (origin: CriticalityDetailsView['declared']['origin']): string => {
  switch (origin.kind) {
    case 'manual': {
      const date = formatDate(origin.setAt);
      const name = origin.setByUserName;
      return name === null ? t`Set by hand on ${date}` : t`Set by hand by ${name} on ${date}`;
    }
    case 'connector': {
      const connectors = formatList(origin.sources.map((source) => (source === XTM_ONE_REPORTING_SOURCE ? t`XTM One` : getConnectorNameBySource(source) ?? source)));
      return t`Reported by ${connectors}`;
    }
    case 'unknown': return t`No source states it`;
  }
};

/** "Payroll (Stores)": the primary asset and the roles of its link that pass the level. */
export const derivedOriginLabel = (origin: DerivedCriterionOrigin): string => {
  const primaryAsset = origin.primaryAssetName;
  const roles = formatList(origin.roles.map(getLinkRoleLabel));
  return t`${primaryAsset} (${roles})`;
};

/** "Payroll (Stores) and 4 others": one name keeps the line short however many primary assets pass the level. */
export const derivedOriginsLabel = (origins: ReadonlyArray<DerivedCriterionOrigin>): string => {
  const [first, ...others] = origins;
  if (first === undefined) {
    return '';
  }
  const named = derivedOriginLabel(first);
  const count = others.length;
  if (count === 0) {
    return named;
  }
  return plural(count, { one: `${named} and # other`, other: `${named} and # others` });
};

/** "Kim Durand (Very High), one level lower", the identity read at its retained criticality. */
export const liftIdentityLabel = (identity: CriticalityLiftIdentity | null): string => {
  if (identity === null) {
    return t`An identity you cannot see or that is no longer in the inventory`;
  }
  const name = assetNameText(identity, t`Unnamed asset`);
  const band = getAssetCriticalityLabel(identity.criticality);
  return t`${name} (${band}), one level lower`;
};
