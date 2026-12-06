import { HeroStat, Text } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import { plural, t } from '@lingui/core/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import { EntityHero, KpiTile } from '../../../components/shared';
import { EMPTY_VALUE, formatDate } from '../../../utils';
import { formatNumber } from '../../../utils/format-number';
import { SourceStack } from '../../integrations/components/source-stack';

const TAB_PATHS = {
  overview: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/overview',
  endpoints: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/endpoints',
  receivedData: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/received-data',
  threatIntelligence: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/threat-intelligence',
  xtmOne: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/xtm-one',
} as const;

interface ThirdPartyHeaderPanelProps {
  thirdPartyId: string,
  name: string,
  description: string | null,
  /** Null while loading. */
  postQuantum: { failed: number, tested: number } | null,
  receivedPrimaryAssetCount: number,
  longestSensitivityLifetimeYears: number | null,
  /** Null while the third party is matched to no threat intelligence organization: nothing could name it. */
  victim: { count: number, lastAt: string | null } | null,
  /** Null while XTM One is being read, or when it could not be. */
  openCtemCaseCount: number | null,
  harvestScenarioCount: number,
  sources: Array<string>,
  actions: ReactNode,
}

/**
 * Every reading opens the tab that details it, even at zero: the tab says why there is nothing. An
 * element, not a component: `HeroStat asChild` writes its content into the element it is given.
 */
const tabLink = (thirdPartyId: string, tab: keyof typeof TAB_PATHS): ReactElement => (
  <Link
    to={TAB_PATHS[tab]}
    params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', thirdPartyId })}
  />
);

const postQuantumValue = (tally: { failed: number, tested: number } | null): string => {
  if (tally === null) {
    return EMPTY_VALUE;
  }
  if (tally.tested === 0) {
    return t({ message: 'Untested', context: 'post-quantum TLS check verdict' });
  }
  const { failed, tested } = tally;
  return i18n._({ id: '{failed} failed of {tested}', message: '{failed} failed of {tested}', values: { failed, tested } });
};

export const ThirdPartyHeaderPanel: FunctionComponent<ThirdPartyHeaderPanelProps> = ({
  thirdPartyId,
  name,
  description,
  postQuantum,
  receivedPrimaryAssetCount,
  longestSensitivityLifetimeYears,
  victim,
  openCtemCaseCount,
  harvestScenarioCount,
  sources,
  actions,
}) => {
  const failed = postQuantum?.failed ?? 0;
  const lifetime = longestSensitivityLifetimeYears === null ? null : plural(longestSensitivityLifetimeYears, { one: '# year', other: '# years' });
  const lastNamed = victim?.lastAt == null ? null : formatDate(victim.lastAt);

  return (
    <EntityHero
      kindIcon="briefcase-business"
      overline={t`Third party`}
      title={name}
      subtitle={description === null || description === '' ? undefined : <Text as="span" variant="content-base" className="text-default-secondary">{description}</Text>}
      actions={actions}
    >
      <HeroStat
        asChild
        icon="lock"
        severity={failed > 0 ? 'critical' : 'neutral'}
        value={postQuantumValue(postQuantum)}
        label={t`Post-quantum TLS check`}
      >
        {tabLink(thirdPartyId, 'endpoints')}
      </HeroStat>
      <HeroStat
        asChild
        icon="database"
        value={formatNumber(receivedPrimaryAssetCount)}
        label={lifetime === null
          ? plural(receivedPrimaryAssetCount, { one: 'Primary asset received', other: 'Primary assets received' })
          : i18n._({ id: 'Primary assets received, up to {lifetime}', message: 'Primary assets received, up to {lifetime}', values: { lifetime } })}
      >
        {tabLink(thirdPartyId, 'receivedData')}
      </HeroStat>
      <HeroStat
        asChild
        icon="triangle-alert"
        severity={victim !== null && victim.count > 0 ? 'high' : 'neutral'}
        value={victim === null ? EMPTY_VALUE : formatNumber(victim.count)}
        label={lastNamed === null
          ? t`Times named as a victim`
          : i18n._({ id: 'Times named as a victim, last on {lastNamed}', message: 'Times named as a victim, last on {lastNamed}', values: { lastNamed } })}
      >
        {tabLink(thirdPartyId, 'threatIntelligence')}
      </HeroStat>
      <HeroStat
        asChild
        icon="clipboard-list"
        severity={openCtemCaseCount !== null && openCtemCaseCount > 0 ? 'medium' : 'neutral'}
        value={openCtemCaseCount === null ? EMPTY_VALUE : formatNumber(openCtemCaseCount)}
        label={plural(openCtemCaseCount ?? 0, { one: 'Open CTEM case in XTM One', other: 'Open CTEM cases in XTM One' })}
      >
        {tabLink(thirdPartyId, 'xtmOne')}
      </HeroStat>
      <HeroStat
        asChild
        icon="custom/target"
        value={formatNumber(harvestScenarioCount)}
        label={plural(harvestScenarioCount, { one: 'Encrypted data exfiltration scenario', other: 'Encrypted data exfiltration scenarios' })}
      >
        {tabLink(thirdPartyId, 'overview')}
      </HeroStat>
      <KpiTile
        isLast
        mark={<SourceStack sources={sources} />}
        caption={plural(sources.length, { one: '# source', other: '# sources' })}
      />
    </EntityHero>
  );
};
