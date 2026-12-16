import type { IconName } from '@filigran/design-system';
import { HeroStat } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import { plural, t } from '@lingui/core/macro';
import type { AssetCategory, AssetCriticality, AssetSubcategory, PostureBand } from '@app/module/client';
import { postureSeverityBand } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import type { CrqPosture } from './crq-posture-tile';
import type { PostureCounts } from '../../../components/shared';
import type { AssetNameParts } from '../../../utils/asset-name-utils';
import { EntityHero, isOpenableCount, KpiTile, resolvePostureScore } from '../../../components/shared';
import { SourceStack } from '../../integrations/components/source-stack';
import { AssetName } from '../../../components/shared/asset-name';
import { EmptyValue } from '../../../components/ui/empty-value';
import { getAssetCategoryLabel } from '../../../utils';
import { ScoreGaugeMark } from '../../finding-score';
import { identityGlanceOf } from '../identity-glance-utils';
import { formatNumber } from '../../../utils/format-number';
import { AssetCriticalityChip, AssetExposureChip } from './asset-chips';
import { CrqPostureTile } from './crq-posture-tile';
import { postureBandWord } from './posture-band-word';

interface AssetHeaderPanelProps {
  tenantId: string,
  supportingAssetId: string,
  assetName: AssetNameParts,
  categoryId: AssetCategory,
  subcategoryId: AssetSubcategory | null,
  criticality: AssetCriticality,
  exposure: 'internet_facing' | 'internal' | 'unknown',
  applicableEvidenceCount: number,
  ttpCount: number,
  /** The names of the sources observing the asset itself. */
  sources: Array<string>,
  /** The names of the sources reporting its applicable findings, `user` for one entered by hand. */
  findingSources: Array<string>,
  /** OpenAEV's raw SUCCESS/FAILED counts, read live; `null` while loading or when OpenAEV has none to give — no tile then. */
  postureCounts: PostureCounts | null,
  crqPosture: CrqPosture | null | undefined,
  actions: ReactNode,
}

/**
 * An identity takes the list's own person-or-robot distinction, so the header and the row agree.
 * One whose subcategory no source stated still shows a person: the tile has to show something, and
 * the robot is kept for what a source said runs unattended.
 */
const kindIconOf = (categoryId: AssetCategory, subcategoryId: AssetSubcategory | null): IconName => {
  if (categoryId !== 'identity') {
    return 'monitor';
  }
  return identityGlanceOf(categoryId, subcategoryId) === 'non-human' ? 'bot' : 'user';
};

const CRITICALITY_TONE: Record<AssetCriticality, 'critical' | 'high' | 'medium' | 'low' | 'neutral'> = {
  very_high: 'critical',
  high: 'high',
  medium: 'medium',
  low: 'low',
  unknown: 'neutral',
};

const EXPOSURE_TONE: Record<'internet_facing' | 'internal' | 'unknown', 'critical' | 'info' | 'neutral'> = {
  internet_facing: 'critical',
  internal: 'info',
  unknown: 'neutral',
};

/** The shared score gauge, speaking the posture's own metric and vocabulary rather than a finding's. */
const PostureGaugeMark: FunctionComponent<{ score: number, band: PostureBand }> = ({ score, band }) => {
  const word = postureBandWord(band);
  return (
    <ScoreGaugeMark
      score={score}
      band={postureSeverityBand(band)}
      label={i18n._({ id: 'OpenAEV Posture score: {score} out of 100, {word}', message: 'OpenAEV Posture score: {score} out of 100, {word}', values: { score, word } })}
    />
  );
};

/** Same anatomy as the finding header: the asset's identity, then a row of readings. */
export const AssetHeaderPanel: FunctionComponent<AssetHeaderPanelProps> = ({
  tenantId,
  supportingAssetId,
  assetName,
  categoryId,
  subcategoryId,
  criticality,
  exposure,
  applicableEvidenceCount,
  ttpCount,
  sources,
  findingSources,
  postureCounts,
  crqPosture,
  actions,
}) => {
  // A hand entry keeps its person mark but is no source to count.
  const reportingFindingSources = findingSources.filter((name) => name !== 'user');
  const categoryLabel = getAssetCategoryLabel(categoryId);
  const postureScore = resolvePostureScore(postureCounts);

  return (
    <EntityHero
      kindIcon={kindIconOf(categoryId, subcategoryId)}
      overline={t`${categoryLabel} asset`}
      title={<AssetName name={assetName.name} derivedName={assetName.derivedName} />}
      actions={actions}
    >
      {postureScore.state === 'no-data' && (
        <KpiTile
          mark={(
            <span
              className="flex h-8 w-8 items-center justify-center font-content-base text-content-base text-default-secondary"
              title={t`OpenAEV Posture: nothing validated yet`}
            >
              <EmptyValue />
            </span>
          )}
          caption={t`OpenAEV Posture`}
          captionClassName="max-w-[7ch]"
        />
      )}
      {postureScore.state === 'scored' && (
        <KpiTile
          mark={<PostureGaugeMark score={postureScore.score} band={postureScore.band} />}
          caption={t`OpenAEV Posture`}
          captionClassName="max-w-[7ch]"
        />
      )}
      <CrqPostureTile tenantId={tenantId} posture={crqPosture} />
      <KpiTile icon="shield" tone={CRITICALITY_TONE[criticality]} caption={t`Criticality`} value={<AssetCriticalityChip criticality={criticality} />} />
      <KpiTile icon="custom/globe-line" tone={EXPOSURE_TONE[exposure]} caption={t`Exposure`} value={<AssetExposureChip exposure={exposure} categoryId={categoryId} />} />
      {isOpenableCount(applicableEvidenceCount)
        ? (
          <HeroStat asChild icon="bug" value={formatNumber(applicableEvidenceCount)} label={t`Applicable findings`}>
            <Link to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/findings" params={{ tenantId, supportingAssetId }} />
          </HeroStat>
        )
        : <HeroStat icon="bug" value={formatNumber(applicableEvidenceCount)} label={t`Applicable findings`} />}
      {isOpenableCount(ttpCount)
        ? (
          <HeroStat asChild icon="custom/target" value={formatNumber(ttpCount)} label={t`Category TTPs`}>
            <Link to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/ttp" params={{ tenantId, supportingAssetId }} />
          </HeroStat>
        )
        : <HeroStat icon="custom/target" value={formatNumber(ttpCount)} label={t`Category TTPs`} />}
      <KpiTile
        mark={<SourceStack sources={sources} />}
        caption={sources.length === 0
          ? t`Asset reported by no source`
          : plural(sources.length, { one: 'Asset reported by # source', other: 'Asset reported by # sources' })}
      />
      <KpiTile
        isLast
        mark={findingSources.length === 0 ? undefined : <SourceStack sources={findingSources} />}
        caption={reportingFindingSources.length === 0
          ? t`Findings reported by no source`
          : plural(reportingFindingSources.length, { one: 'Findings reported by # source', other: 'Findings reported by # sources' })}
      />
    </EntityHero>
  );
};
