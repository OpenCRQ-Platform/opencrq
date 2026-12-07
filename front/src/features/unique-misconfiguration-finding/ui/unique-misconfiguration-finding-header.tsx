import { Button, HeroStat, Icon, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import { skipToken, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { FixGainTotal } from '../../finding-detail/misconfiguration-reading-utils';
import { EntityHero, isOpenableCount, KpiTile } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { formatNumber } from '../../../utils/format-number';
import { SourceStack } from '../../integrations/components/source-stack';
import { CountsAgainstStat, FIX_GAINS_ANCHOR, fixGainValue } from '../../finding-detail/ui/misconfiguration-finding-dossier';
import { rerunLinkOf, testLinksOf } from '../../finding-detail/misconfiguration-reading-utils';
import { misconfigurationKindLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { fixLeversTotalOf } from '../unique-misconfiguration-finding-utils';

const UNIQUE_MISCONFIGURATION_ROUTE = '/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind';

const fixGainCaption = (total: FixGainTotal): string => (total.state === 'amount'
  ? plural(total.scenarios, { one: 'Fixing every asset, # scenario', other: 'Fixing every asset, # scenarios' })
  : t`Fix gain`);

/** The test behind the finding reported last, launched again from its scenario. */
const RerunButton: FunctionComponent<{ evidenceId: string }> = ({ evidenceId }) => {
  const trpc = useTRPC();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: connectorsStatus } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());
  const rerunLink = finding ? rerunLinkOf(testLinksOf(finding, connectorsStatus?.openaev.url ?? null)) : null;
  if (rerunLink === null) {
    return null;
  }
  return (
    <Button priority="secondary" asChild>
      <a href={rerunLink} target="_blank" rel="noopener noreferrer">
        {t`Rerun in OpenAEV`}
        <Icon name="external-link" size={16} />
      </a>
    </Button>
  );
};

interface UniqueMisconfigurationFindingHeaderProps {
  tenantId: string,
  organizationId: string | null,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
  affectedAssetCount: number,
  thirdPartyAssetCount: number,
  sources: Array<string>,
  latestEvidenceId: string | null,
}

/** A misconfiguration carries no score: the control it counts against carries the risk. */
export const UniqueMisconfigurationFindingHeader: FunctionComponent<UniqueMisconfigurationFindingHeaderProps> = ({
  tenantId,
  organizationId,
  check,
  kind,
  affectedAssetCount,
  thirdPartyAssetCount,
  sources,
  latestEvidenceId,
}) => {
  const trpc = useTRPC();
  const { data: targets } = useQuery(trpc.measurementRules.getMisconfigurationTargets.queryOptions({ check, kind }));
  const { data: levers } = useQuery(trpc.crqIndicators.getMisconfigurationFixLevers.queryOptions(
    // Only a measured control's check has a lever to fix: an OpenAEV weakness measures none.
    check === 'tls-pqc' ? { checkName: check, kind, organizationId } : skipToken,
  ));
  const gainTotal = levers === undefined ? null : fixLeversTotalOf(levers);
  const affectedAssetsLabel = plural(affectedAssetCount, { one: 'Affected asset', other: 'Affected assets' });
  const thirdPartyLabel = t`Operated by a third party`;

  return (
    <EntityHero
      kindIcon="sliders-horizontal"
      overline={t`Unique misconfiguration finding`}
      title={misconfigurationKindLabel(kind)}
      subtitle={<Text as="span" variant="content-base" className="truncate text-default-secondary">{t`Found by the ${check} test`}</Text>}
      actions={latestEvidenceId === null ? undefined : <RerunButton evidenceId={latestEvidenceId} />}
    >
      {isOpenableCount(affectedAssetCount)
        ? (
          <HeroStat asChild icon="layers" severity="critical" value={formatNumber(affectedAssetCount)} label={affectedAssetsLabel}>
            <Link from={UNIQUE_MISCONFIGURATION_ROUTE} to="assets" />
          </HeroStat>
        )
        : <HeroStat icon="layers" value={formatNumber(affectedAssetCount)} label={affectedAssetsLabel} />}
      {isOpenableCount(thirdPartyAssetCount)
        ? (
          <HeroStat asChild icon="users" value={formatNumber(thirdPartyAssetCount)} label={thirdPartyLabel}>
            <Link from={UNIQUE_MISCONFIGURATION_ROUTE} to="assets" search={{ operatedBy: 'third-party' }} />
          </HeroStat>
        )
        : <HeroStat icon="users" value={formatNumber(thirdPartyAssetCount)} label={thirdPartyLabel} />}
      <CountsAgainstStat tenantId={tenantId} target={targets === undefined ? undefined : targets.at(0) ?? null} />
      {gainTotal !== null && (
        <HeroStat
          asChild
          icon="arrow-down"
          severity={gainTotal.state === 'amount' ? 'low' : 'neutral'}
          value={fixGainValue(gainTotal)}
          label={fixGainCaption(gainTotal)}
        >
          <Link from={UNIQUE_MISCONFIGURATION_ROUTE} to="overview" hash={FIX_GAINS_ANCHOR} resetScroll={false} />
        </HeroStat>
      )}
      <KpiTile
        isLast
        mark={<SourceStack sources={sources} />}
        caption={plural(sources.length, { one: '# source', other: '# sources' })}
      />
    </EntityHero>
  );
};
