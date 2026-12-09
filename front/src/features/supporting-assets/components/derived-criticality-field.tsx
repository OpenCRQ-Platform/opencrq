import { Text } from '@filigran/design-system';
import type { DerivedCriticality } from '@app/module/client';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { CardField, MetricInfo, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { formatList } from '../../../utils';
import { securityCriteriaOrder } from '../../asset-dependencies/link-roles-utils';
import { SecurityNeedChip } from '../../primary-assets/components/security-need-chip';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { derivedOriginLabel, derivedOriginsLabel, NAMED_ORIGINS } from '../derived-criticality-labels';

/** Per criterion, the highest level the asset's direct links pass, and the primary assets and roles giving it. */
export const DerivedCriticalityField: FunctionComponent<{ derived: DerivedCriticality, className?: string }> = ({ derived, className }) => {
  const order = securityCriteriaOrder(i18n.locale);
  const criteria = [...derived.criteria].sort((a, b) => order.indexOf(a.criterion) - order.indexOf(b.criterion));
  return (
    <CardField
      className={className}
      title={(
        <span className="flex items-center gap-1.5">
          {t`Derived criticality`}
          <MetricInfo
            title={t`Derived criticality`}
            what={t`The security needs of the primary assets this asset is directly linked to, passed through the roles of each link.`}
            how={t`A role passing a criterion in full gives the primary asset's level, a role passing it lower gives one level less. Several links give the highest. A link from another supporting asset passes nothing.`}
          />
        </span>
      )}
    >
      {criteria.length === 0
        ? <Text as="p" variant="content-compact" className="text-default-secondary">{t`No direct link to a primary asset with security needs.`}</Text>
        : (
          <ul className="flex flex-col gap-2">
            {criteria.map((entry) => (
              <li key={entry.criterion} className="grid grid-cols-[minmax(0,7rem)_auto_minmax(0,1fr)] items-center gap-3">
                <Text as="span" variant="content-compact" className="text-default-secondary">{securityCriterionLabel(entry.criterion)}</Text>
                <SecurityNeedChip level={entry.level} />
                {entry.origins.length > NAMED_ORIGINS
                  ? (
                    <TooltipHintProvider>
                      <TooltipHint hint={formatList(entry.origins.map(derivedOriginLabel))}>
                        <span className="min-w-0 underline decoration-dotted underline-offset-2"><Text as="span" variant="content-compact">{derivedOriginsLabel(entry.origins)}</Text></span>
                      </TooltipHint>
                    </TooltipHintProvider>
                  )
                  : <Text as="span" variant="content-compact" className="min-w-0">{derivedOriginsLabel(entry.origins)}</Text>}
              </li>
            ))}
          </ul>
        )}
    </CardField>
  );
};
