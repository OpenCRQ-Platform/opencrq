import { HeroStat, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { AssetCategory, DismissalType, EvidenceHistoryOrigin, SeverityBand } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import type { AssetNameParts } from '../../../utils/asset-name-utils';
import {
  EntityHero,
  isOpenableCount,
  KpiTile,
  TooltipHint,
  TooltipHintProvider,
} from '../../../components/shared';
import { SourceStack } from '../../integrations/components/source-stack';
import { AssetName } from '../../../components/shared/asset-name';
import { NoNvdRecordInfo, PendingVectorInfo, ScoreGaugeMark, severityBandLabel } from '../../finding-score';
import { getAssetCategoryLabel } from '../../../utils';
import { assetNameDisplay } from '../../../utils/asset-name-utils';
import { formatNumber } from '../../../utils/format-number';
import { EvidenceStateChip } from './finding-chips';

interface FindingHeaderPanelProps {
  tenantId: string,
  cveId: string,
  cveTitle: string | null,
  /** Null until the recompute has scored the finding, together with the band. */
  score: number | null,
  /** Sits after the score tile's caption, for the arithmetic behind the figure. */
  scoreInfo?: ReactNode,
  band: SeverityBand | null,
  pendingVector: boolean,
  /** An NVD pass read the CVE and found no record: the vector the score waits on will not come from NVD. */
  nvdRecordMissing: boolean,
  supportingAssetId: string,
  assetName: AssetNameParts,
  assetCategoryId: AssetCategory,
  state: 'applicable' | 'dismissed',
  /** What wrote the latest history row, null on a finding that has none. */
  stateOrigin: EvidenceHistoryOrigin | null,
  /** The type a person set the finding aside under; null while it is applicable. */
  dismissalType: DismissalType | null,
  /** How long the finding has been in its current state, already worded by the score vocabulary. */
  stateDuration: string | null,
  otherImpactedAssetCount: number,
  /** Every connector reporting the finding (CAP-4); empty when a person attached it by hand. */
  sources: Array<string>,
  actions: ReactNode,
}

/**
 * Triage in one glance: what the finding is, what it scores, and the four readings around it.
 *
 * CVSS, EPSS and the KEV listing are not here. They describe the flaw rather than this instance of
 * it, and the Overview tab's Vulnerability card states all three with the feed and date behind each.
 */
export const FindingHeaderPanel: FunctionComponent<FindingHeaderPanelProps> = ({
  tenantId,
  cveId,
  cveTitle,
  score,
  scoreInfo,
  band,
  pendingVector,
  nvdRecordMissing,
  supportingAssetId,
  assetName,
  assetCategoryId,
  state,
  stateOrigin,
  dismissalType,
  stateDuration,
  otherImpactedAssetCount,
  sources,
  actions,
}) => {
  const categoryLabel = getAssetCategoryLabel(assetCategoryId);
  const bandWord = band === null ? '' : severityBandLabel(band);
  const otherAssetsLabel = plural(otherImpactedAssetCount, { one: 'other impacted asset', other: 'other impacted assets' });
  // The pivots beside the title can cut it at 1080: its hint shows it whole, as the subtitle's does.
  const title = assetNameDisplay(assetName).kind === 'unnamed' ? (
    <span className="font-content-code">{cveId}</span>
  ) : (
    // One message rather than two ids around a translated preposition: the pair reads in
    // its own order in a language that does not put the flaw first.
    <Trans>
      <span className="font-content-code">{cveId}</span>
      {' '}
      <span className="font-content-base text-default-secondary">on</span>
      {' '}
      <AssetName name={assetName.name} derivedName={assetName.derivedName} className="font-content-code" />
    </Trans>
  );

  return (
    <EntityHero
      kindIcon="bug"
      overline={t`CVE finding`}
      title={(
        <TooltipHintProvider>
          <TooltipHint hint={title}>
            <span>{title}</span>
          </TooltipHint>
        </TooltipHintProvider>
      )}
      subtitle={cveTitle === null ? undefined : (
        <TooltipHintProvider>
          <TooltipHint hint={cveTitle}>
            <Text as="span" variant="content-base" className="truncate text-default-secondary">{cveTitle}</Text>
          </TooltipHint>
        </TooltipHintProvider>
      )}
      actions={actions}
    >
      {pendingVector && (nvdRecordMissing
        ? <KpiTile icon="circle-alert" tone="neutral" caption={t`No usable NVD record`} captionAdornment={<NoNvdRecordInfo />} />
        : <KpiTile icon="clock" tone="neutral" caption={t`Pending vector`} captionAdornment={<PendingVectorInfo />} />)}
      {!pendingVector && (score === null || band === null) && (
        <KpiTile icon="clock" tone="neutral" caption={t`Not scored yet`} />
      )}
      {score !== null && band !== null && (
        <KpiTile
          mark={(
            <ScoreGaugeMark
              score={score}
              band={band}
              label={t`Finding score: ${score} out of 100, ${bandWord} band`}
            />
          )}
          caption={t`Finding score`}
          captionAdornment={scoreInfo}
        />
      )}
      <KpiTile
        icon="activity"
        tone={state === 'applicable' ? 'critical' : 'neutral'}
        caption={stateDuration ?? t`State`}
        value={<EvidenceStateChip state={state} kind="cve" origin={stateOrigin} dismissalType={dismissalType} />}
      />
      <HeroStat asChild icon="monitor" value={<AssetName name={assetName.name} derivedName={assetName.derivedName} />} label={t`${categoryLabel} asset`}>
        <Link
          to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/overview"
          params={{ tenantId, supportingAssetId }}
        />
      </HeroStat>
      {isOpenableCount(otherImpactedAssetCount)
        ? (
          <HeroStat asChild icon="layers" value={formatNumber(otherImpactedAssetCount)} label={otherAssetsLabel}>
            <Link
              to="/$tenantId/{-$organizationId}/findings/cve/$cveId"
              params={{ tenantId, cveId }}
            />
          </HeroStat>
        )
        : <HeroStat icon="layers" value={formatNumber(otherImpactedAssetCount)} label={otherAssetsLabel} />}
      <KpiTile
        isLast
        mark={<SourceStack sources={sources} />}
        caption={plural(sources.length, { one: '# source', other: '# sources' })}
      />
    </EntityHero>
  );
};
