import type { EffectiveSecurityNeed, EffectiveSecurityNeeds } from '@app/module/client';
import { SECURITY_NEED_CRITERIA } from '@app/module/client';
import { Text } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { BusinessResourceRow } from '../../business-value-categories';
import { CardField } from '../../../components/shared/info-field';
import { businessResourceName } from '../../business-value-categories';
import { securityCriterionLabel } from '../primary-asset-fields-labels';
import { overallEffectiveNeed } from '../primary-asset-fields-utils';
import { SecurityNeedChip } from './security-need-chip';

const NotSet: FunctionComponent = () => (
  <Text variant="content-base" className="text-default-secondary">{t`Not set`}</Text>
);

const defaultSourceNames = (codes: ReadonlyArray<string>, categories: ReadonlyArray<BusinessResourceRow>): string =>
  new Intl.ListFormat(i18n.locale || 'en', { type: 'conjunction' }).format(
    codes.map((code) => businessResourceName(categories.find((category) => category.code === code) ?? { code, name: code })),
  );

const EffectiveNeedValue: FunctionComponent<{ need: EffectiveSecurityNeed | null, categories: ReadonlyArray<BusinessResourceRow> }> = ({ need, categories }) => {
  if (need === null) {
    return <NotSet />;
  }
  if (need.origin === 'rated') {
    return <SecurityNeedChip level={need.level} />;
  }
  const sources = defaultSourceNames(need.categoryCodes, categories);
  return (
    <div className="flex flex-col items-start gap-1">
      <SecurityNeedChip level={need.level} />
      <Text variant="content-compact" className="text-default-secondary">{t`Default from ${sources}`}</Text>
    </div>
  );
};

interface EffectiveSecurityNeedsProps {
  needs: EffectiveSecurityNeeds,
  categories: ReadonlyArray<BusinessResourceRow>,
}

export const EffectiveSecurityNeedsFields: FunctionComponent<EffectiveSecurityNeedsProps> = ({ needs, categories }) => {
  const overall = overallEffectiveNeed(needs);
  const anyDefaulted = SECURITY_NEED_CRITERIA.some((criterion) => needs[criterion]?.origin === 'defaulted');
  return (
    <>
      <CardField title={t`Overall level`}>
        {overall === null
          ? <NotSet />
          : (
            <div className="flex items-center gap-2">
              <SecurityNeedChip level={overall.level} />
              {overall.defaulted && <Text as="span" variant="content-compact" className="text-default-secondary">{t`Default`}</Text>}
            </div>
          )}
      </CardField>
      <div className="grid grid-cols-4 gap-4">
        {SECURITY_NEED_CRITERIA.map((criterion) => (
          <CardField key={criterion} title={securityCriterionLabel(criterion)}>
            <EffectiveNeedValue need={needs[criterion]} categories={categories} />
          </CardField>
        ))}
      </div>
      {anyDefaulted && (
        <Text variant="content-compact" className="text-default-secondary">
          {t`A need left unrated takes the default of the asset's business resources. A default is a starting point: rating the need replaces it.`}
        </Text>
      )}
    </>
  );
};
