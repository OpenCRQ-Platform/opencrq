import type { SecurityNeedLevel } from '@app/module/client';
import { Chip, HeroStat } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { EntityHero, KpiTile } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatNumber } from '../../../utils/format-number';
import { businessResourceName } from '../../business-value-categories';
import { formatDuration } from '../primary-asset-fields-labels';
import { SecurityNeedChip, securityNeedSeverity } from './security-need-chip';

interface PrimaryAssetHeroProps {
  name: string,
  reference: string | null,
  businessResources: ReadonlyArray<{ id: string, code: string, name: string }>,
  overallSecurityNeed: SecurityNeedLevel | null,
  mtpdMinutes: number | null,
  /** Null while it loads: the tile is left out rather than drawn at zero. */
  supportingAssetCount: number | null,
  onShowDependencies: () => void,
}

export const PrimaryAssetHero: FunctionComponent<PrimaryAssetHeroProps> = ({
  name,
  reference,
  businessResources,
  overallSecurityNeed,
  mtpdMinutes,
  supportingAssetCount,
  onShowDependencies,
}) => (
  <EntityHero
    kindIcon="building-2"
    overline={t`Primary asset`}
    title={(
      <>
        {reference !== null && <span className="mr-2 text-default-secondary">{reference}</span>}
        {name}
      </>
    )}
    subtitle={businessResources.length === 0 ? undefined : (
      <div className="flex flex-wrap gap-2 pt-1">
        {businessResources.map((resource) => <Chip key={resource.id} label={businessResourceName(resource)} />)}
      </div>
    )}
  >
    <KpiTile
      icon="shield"
      tone={overallSecurityNeed === null ? 'neutral' : securityNeedSeverity(overallSecurityNeed)}
      caption={t`Security need`}
      value={overallSecurityNeed === null ? <EmptyValue /> : <SecurityNeedChip level={overallSecurityNeed} />}
    />
    <KpiTile
      icon="clock"
      caption={t`MTPD`}
      value={mtpdMinutes === null ? <EmptyValue /> : formatDuration(mtpdMinutes)}
      isLast={supportingAssetCount === null}
    />
    {supportingAssetCount !== null && (
      <HeroStat asChild icon="server" value={formatNumber(supportingAssetCount)} label={t`Supporting assets`}>
        <button type="button" onClick={onShowDependencies} />
      </HeroStat>
    )}
  </EntityHero>
);
