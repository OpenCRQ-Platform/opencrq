import { Chip, HeroStat } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { Link, linkOptions, Outlet, useParams } from '@tanstack/react-router';
import { skipToken, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { EntityHero, isOpenableCount, KpiTile, RouteTabs } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { useTRPC } from '../../../lib';
import { getAssetCategoryLabel } from '../../../utils';
import { assetNameDisplay } from '../../../utils/asset-name-utils';
import { formatNumber } from '../../../utils/format-number';
import { stateDurationLabel } from '../../finding-score';
import { hasLiveConnectorSource } from '../../supporting-assets/connectors-utils';
import { getFindingStateSince } from '../../supporting-assets/finding-dates-utils';
import { causeFacts } from '../finding-cause-utils';
import { findingTypeOverline } from '../finding-type-vocabulary';
import { checkFindingType, misconfigurationFlawKind, misconfigurationLabel, noEngineEffectLabel } from '../misconfiguration-vocabulary';
import { EvidenceStateChip } from './finding-chips';
import { FindingStateActions } from './finding-state-actions';
import { ObservationsTile } from './observations-tile';

const FINDING_ROUTE = '/$tenantId/{-$organizationId}/findings/$evidenceId';

interface MisconfigurationFindingDossierProps {
  evidenceId: string,
  tenantId: string,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
}

/**
 * A configuration check's finding on one asset and port, laid out as the CVE finding's: triage in the
 * hero, the evidence under the tabs. It carries no score: the control it counts against carries the risk.
 */
export const MisconfigurationFindingDossier: FunctionComponent<MisconfigurationFindingDossierProps> = ({ evidenceId, tenantId, check, kind }) => {
  const trpc = useTRPC();
  const { organizationId } = useParams({ strict: false });
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: unique } = useQuery(trpc.findingScore.getUniqueMisconfigurationFinding.queryOptions(finding == null
    ? skipToken
    : { check, kind, detail: finding.misconfigurationDetail, organizationId: organizationId ?? null }));
  const { data: targets } = useQuery(trpc.measurementRules.getMisconfigurationTargets.queryOptions({ check, kind }));

  if (!finding) {
    return null;
  }
  const latest = finding.history.at(-1);
  const state = finding.currentState ?? 'applicable';
  const name = misconfigurationLabel(kind, finding.misconfigurationPort, finding.misconfigurationDetail);
  const categoryLabel = finding.assetCategoryId === null ? null : getAssetCategoryLabel(finding.assetCategoryId);
  // The unique finding counts this asset while its finding is applicable.
  const otherImpactedAssetCount = unique === undefined ? null : Math.max(0, unique.affectedAssetCount - (state === 'applicable' ? 1 : 0));
  const otherAssetsLabel = otherImpactedAssetCount === null ? '' : plural(otherImpactedAssetCount, { one: 'other impacted asset', other: 'other impacted assets' });

  const tabs = [
    { key: 'overview', label: t`Overview`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'overview' }) },
    { key: 'observations', label: t`Observations`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'observations' }) },
    { key: 'controls', label: t`Controls`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'controls' }) },
    { key: 'attack', label: t`Attack`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'attack' }) },
    { key: 'activity', label: t`Activity`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'activity' }) },
    { key: 'events', label: t`Events`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'events' }) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <EntityHero
        kindIcon="sliders-horizontal"
        overline={findingTypeOverline(checkFindingType(check, kind))}
        title={assetNameDisplay({ name: finding.assetName, derivedName: finding.assetDerivedName }).kind === 'unnamed' ? name : (
          // One message rather than two names around a translated preposition: the pair reads in
          // its own order in a language that does not put the check first.
          <Trans>
            {name}
            {' '}
            <span className="font-content-base text-default-secondary">on</span>
            {' '}
            <AssetName name={finding.assetName} derivedName={finding.assetDerivedName} />
          </Trans>
        )}
        subtitle={targets !== undefined && targets.length === 0 ? <Chip label={noEngineEffectLabel()} className="shrink-0" /> : undefined}
        actions={(
          <FindingStateActions
            evidenceId={evidenceId}
            currentState={state}
            isManuallySet={latest !== undefined && causeFacts(latest.origin).decision}
            isConnectorBacked={hasLiveConnectorSource(finding.sources)}
            isHandAttached={finding.sources.length === 0}
          />
        )}
      >
        <KpiTile
          icon="activity"
          tone={state === 'applicable' ? 'critical' : 'neutral'}
          caption={stateDurationLabel(state, getFindingStateSince(finding.history), { kind: misconfigurationFlawKind(check), latest: latest ?? null }) ?? t`State`}
          value={<EvidenceStateChip state={state} kind={misconfigurationFlawKind(check)} origin={latest?.origin ?? null} dismissalType={latest?.dismissalType ?? null} />}
        />
        <HeroStat
          asChild
          icon="monitor"
          value={<AssetName name={finding.assetName} derivedName={finding.assetDerivedName} />}
          label={categoryLabel === null ? t`Asset` : t`${categoryLabel} asset`}
        >
          <Link
            to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/overview"
            params={{ tenantId, supportingAssetId: finding.supportingAssetId }}
          />
        </HeroStat>
        {otherImpactedAssetCount !== null && (isOpenableCount(otherImpactedAssetCount)
          ? (
            <HeroStat asChild icon="layers" value={formatNumber(otherImpactedAssetCount)} label={otherAssetsLabel}>
              <Link
                to="/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/overview"
                params={(prev) => ({ ...prev, tenantId, findingType: checkFindingType(check, kind), check, kind })}
                search={{ detail: finding.misconfigurationDetail ?? undefined }}
              />
            </HeroStat>
          )
          : <HeroStat icon="layers" value={formatNumber(otherImpactedAssetCount)} label={otherAssetsLabel} />)}
        <ObservationsTile observationSources={finding.observationSources} />
      </EntityHero>
      <RouteTabs tabs={tabs} />
      <Outlet />
    </div>
  );
};
