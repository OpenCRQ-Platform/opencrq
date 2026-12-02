import { Chip, HeroStat } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { ExpectationType } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { EntityHero, isOpenableCount, KpiTile } from '../../../components/shared';
import { SourceStack } from '../../integrations/components/source-stack';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatNumber } from '../../../utils/format-number';
import { getEndpointPlatformLabel, getExpectationTypeLabel } from '../../../utils';

interface UniqueTechniqueFindingHeaderPanelProps {
  externalId: string,
  name: string,
  expectationType: ExpectationType,
  affectedAssetCount: number,
  platforms: Array<string>,
  sources: Array<string>,
}

/** Technique findings carry no score, hence no score tile. */
export const UniqueTechniqueFindingHeaderPanel: FunctionComponent<UniqueTechniqueFindingHeaderPanelProps> = ({
  externalId,
  name,
  expectationType,
  affectedAssetCount,
  platforms,
  sources,
}) => {
  const affectedAssetsLabel = plural(affectedAssetCount, { one: 'Affected asset', other: 'Affected assets' });

  return (
    <EntityHero
      kindIcon="radar"
      overline={t`Unique technique finding`}
      title={(
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="truncate">
            <span className="font-content-code">{externalId}</span>
            {' '}
            {name}
          </span>
          <Chip label={getExpectationTypeLabel(expectationType)} />
        </span>
      )}
    >
      {isOpenableCount(affectedAssetCount)
        ? (
          <HeroStat asChild icon="layers" value={formatNumber(affectedAssetCount)} label={affectedAssetsLabel}>
            <Link from="/$tenantId/{-$organizationId}/findings/technique/$externalId/$expectationType" to="assets" />
          </HeroStat>
        )
        : <HeroStat icon="layers" value={formatNumber(affectedAssetCount)} label={affectedAssetsLabel} />}
      <KpiTile
        icon="monitor"
        caption={plural(platforms.length, { one: 'Platform', other: 'Platforms' })}
        value={platforms.length === 0
          ? <EmptyValue />
          : (
            <span className="flex flex-wrap gap-1.5 font-content-base">
              {platforms.map((platform) => <Chip key={platform} label={getEndpointPlatformLabel(platform)} />)}
            </span>
          )}
      />
      <HeroStat asChild icon="shield" value={externalId} label={t`MITRE ATT&CK`}>
        <Link
          to="/$tenantId/{-$organizationId}/settings/taxonomies/mitre-attack/techniques/$techniqueExternalId"
          params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', techniqueExternalId: externalId })}
        />
      </HeroStat>
      <KpiTile
        isLast
        mark={<SourceStack sources={sources} />}
        caption={plural(sources.length, { one: '# source', other: '# sources' })}
      />
    </EntityHero>
  );
};
