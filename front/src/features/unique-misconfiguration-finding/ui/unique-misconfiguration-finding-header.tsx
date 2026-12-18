import { HeroStat } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { FindingDefinitionKind, MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { EntityHero, isOpenableCount, KpiTile } from '../../../components/shared';
import { formatNumber } from '../../../utils/format-number';
import { SourceStack } from '../../integrations/components/source-stack';
import { uniqueFindingTypeOverline } from '../../finding-detail/finding-type-vocabulary';
import { configurationCheckName, isPostedWeakness } from '../../finding-detail/misconfiguration-vocabulary';

const UNIQUE_MISCONFIGURATION_ROUTE = '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind';

interface UniqueMisconfigurationFindingHeaderProps {
  type: Extract<FindingDefinitionKind, 'misconfiguration' | 'compliance_check'>,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
  detail: string | null,
  affectedAssetCount: number,
  passedAssetCount: number,
  thirdPartyAssetCount: number,
  sources: Array<string>,
}

/** A check carries no score: the control it counts against carries the risk. */
export const UniqueMisconfigurationFindingHeader: FunctionComponent<UniqueMisconfigurationFindingHeaderProps> = ({
  check,
  kind,
  detail,
  affectedAssetCount,
  passedAssetCount,
  thirdPartyAssetCount,
  sources,
  type,
}) => {
  const applicableLabel = type === 'compliance_check'
    ? plural(affectedAssetCount, { one: 'Failed asset', other: 'Failed assets' })
    : plural(affectedAssetCount, { one: 'Applicable asset', other: 'Applicable assets' });
  const passedLabel = plural(passedAssetCount, { one: 'Passed asset', other: 'Passed assets' });
  const thirdPartyLabel = t`Operated by a third party`;
  const search = { detail: detail ?? undefined };

  return (
    <EntityHero kindIcon="sliders-horizontal" overline={uniqueFindingTypeOverline(type)} title={detail ?? configurationCheckName(kind)}>
      {isOpenableCount(affectedAssetCount)
        ? (
          <HeroStat asChild icon="layers" severity="critical" value={formatNumber(affectedAssetCount)} label={applicableLabel}>
            <Link from={UNIQUE_MISCONFIGURATION_ROUTE} to="assets" search={search} />
          </HeroStat>
        )
        : <HeroStat icon="layers" value={formatNumber(affectedAssetCount)} label={applicableLabel} />}
      {isPostedWeakness(check) ? null : isOpenableCount(passedAssetCount)
        ? (
          <HeroStat asChild icon="check" value={formatNumber(passedAssetCount)} label={passedLabel}>
            <Link from={UNIQUE_MISCONFIGURATION_ROUTE} to="assets" search={{ ...search, state: 'all' }} />
          </HeroStat>
        )
        : <HeroStat icon="check" value={formatNumber(passedAssetCount)} label={passedLabel} />}
      {isOpenableCount(thirdPartyAssetCount)
        ? (
          <HeroStat asChild icon="users" value={formatNumber(thirdPartyAssetCount)} label={thirdPartyLabel}>
            <Link from={UNIQUE_MISCONFIGURATION_ROUTE} to="assets" search={{ ...search, operatedBy: 'third-party' }} />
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
