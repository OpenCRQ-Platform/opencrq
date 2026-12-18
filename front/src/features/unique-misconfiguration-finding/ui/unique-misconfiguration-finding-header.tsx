import { HeroStat } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { CheckRef } from '../../finding-detail/check-ref';
import { EntityHero, isOpenableCount, KpiTile } from '../../../components/shared';
import { formatNumber } from '../../../utils/format-number';
import { SourceStack } from '../../integrations/components/source-stack';
import { uniqueFindingTypeOverline } from '../../finding-detail/finding-type-vocabulary';
import { isCheckNameRef } from '../../finding-detail/check-ref';
import { checkRefFindingType, isPostedCheckRef } from '../../finding-detail/misconfiguration-vocabulary';

const UNIQUE_MISCONFIGURATION_ROUTE = '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind';
const UNIQUE_COMPLIANCE_CHECK_ROUTE = '/$tenantId/{-$organizationId}/findings/compliance_check/$checkName';

interface AssetsSearch {
  state?: 'all',
  operatedBy?: 'third-party',
}

const assetsLink = (checkRef: CheckRef, search: AssetsSearch): ReactElement => (isCheckNameRef(checkRef)
  ? <Link from={UNIQUE_COMPLIANCE_CHECK_ROUTE} to="assets" search={search} />
  : <Link from={UNIQUE_MISCONFIGURATION_ROUTE} to="assets" search={{ detail: checkRef.detail ?? undefined, ...search }} />);

interface UniqueMisconfigurationFindingHeaderProps {
  checkRef: CheckRef,
  /** What the finding is called: a check's definition name, a misconfiguration's wording or kind. */
  name: string,
  affectedAssetCount: number,
  passedAssetCount: number,
  thirdPartyAssetCount: number,
  sources: Array<string>,
}

/** A check carries no score: the control it counts against carries the risk. */
export const UniqueMisconfigurationFindingHeader: FunctionComponent<UniqueMisconfigurationFindingHeaderProps> = ({
  checkRef,
  name,
  affectedAssetCount,
  passedAssetCount,
  thirdPartyAssetCount,
  sources,
}) => {
  const type = checkRefFindingType(checkRef);
  const applicableLabel = type === 'compliance_check'
    ? plural(affectedAssetCount, { one: 'Failed asset', other: 'Failed assets' })
    : plural(affectedAssetCount, { one: 'Applicable asset', other: 'Applicable assets' });
  const passedLabel = plural(passedAssetCount, { one: 'Passed asset', other: 'Passed assets' });
  const thirdPartyLabel = t`Operated by a third party`;

  return (
    <EntityHero kindIcon="sliders-horizontal" overline={uniqueFindingTypeOverline(type)} title={name}>
      {isOpenableCount(affectedAssetCount)
        ? (
          <HeroStat asChild icon="layers" severity="critical" value={formatNumber(affectedAssetCount)} label={applicableLabel}>
            {assetsLink(checkRef, {})}
          </HeroStat>
        )
        : <HeroStat icon="layers" value={formatNumber(affectedAssetCount)} label={applicableLabel} />}
      {isPostedCheckRef(checkRef) ? null : isOpenableCount(passedAssetCount)
        ? (
          <HeroStat asChild icon="check" value={formatNumber(passedAssetCount)} label={passedLabel}>
            {assetsLink(checkRef, { state: 'all' })}
          </HeroStat>
        )
        : <HeroStat icon="check" value={formatNumber(passedAssetCount)} label={passedLabel} />}
      {isOpenableCount(thirdPartyAssetCount)
        ? (
          <HeroStat asChild icon="users" value={formatNumber(thirdPartyAssetCount)} label={thirdPartyLabel}>
            {assetsLink(checkRef, { operatedBy: 'third-party' })}
          </HeroStat>
        )
        : <HeroStat icon="users" value={formatNumber(thirdPartyAssetCount)} label={thirdPartyLabel} />}
      <KpiTile
        isLast
        mark={<SourceStack sources={sources} />}
        caption={plural(sources.length, { one: '# source', other: '# sources' })}
      />
    </EntityHero>
  );
};
