import { Chip, Hero, HeroBody, HeroHeader, HeroStat, Text, Thumbnail } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ThreatAnalysisDetailData } from './threat-detail-tabs';
import { useOpenCtiBaseUrl } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { formatDate, formatFractionAsPercent } from '../../../utils';
import { EMPTY_VALUE } from '../../../utils/empty-value';
import { KpiTile } from '../../../components/shared/kpi-tile';
import { TooltipHint, TooltipHintProvider } from '../../../components/shared/tooltip-hint';
import { buildOpenCtiObjectLink } from '../../supporting-assets/connectors-utils';
import { XtmPivotEmblems } from '../../xtm/xtm-counterparts';
import { ResourceLevelGauge, resourceLevelLabel } from './resource-level-gauge';
import { ThreatActionsMenu } from './threat-actions-menu';
import { activityStatSeverity, countConcerningTargets, pickBestOutcomeMatch, threatActivityStatus, threatActivityStatusLabel } from './threat-hero-utils';
import { ThreatQuantifyAction } from './threat-quantify-action';
import { ThreatTypeChip } from './threat-type-chip';
import { ThreatTypeIcon } from './threat-type-icon';

interface ThreatHeroProps {
  detail: ThreatAnalysisDetailData,
}

/**
 * The header every tab of a threat shares. It carries no description and no confidence, which
 * would repeat on every tab: the overview holds them.
 */
export const ThreatHero: FunctionComponent<ThreatHeroProps> = ({ detail }) => {
  const trpc = useTRPC();
  const { analysis, origin, activity, locations, sectors } = detail;
  const titleId = useId();
  const openctiUrl = useOpenCtiBaseUrl();
  const { data: outcomes } = useQuery(trpc.threats.getOutcomeScoresForAnalysis.queryOptions({ analysisId: analysis.id }));

  const openctiLink = origin.kind === 'connector' ? buildOpenCtiObjectLink(openctiUrl, origin.stixId) : null;
  // The same threat in the other XTM products, by its STIX id. A threat that came from the OpenCTI
  // stream is found there from its origin link; the lookup decides for OpenAEV and for a STIX import.
  const sourced = openctiLink === null
    ? undefined
    : { opencti: { key: analysis.stixId, product: 'opencti' as const, objectId: analysis.stixId, objectType: t`Threat`, objectName: analysis.name, objectUrl: openctiLink, facts: [] } };
  const pivots = <XtmPivotEmblems kind="THREAT" objectKey={analysis.stixId} sourced={sourced} />;

  const activityStatus = threatActivityStatus(activity.lastObservedAt, new Date());
  const date = activity.lastObservedAt ? formatDate(activity.lastObservedAt) : null;
  // Read from data presence, not the query status: a failed refetch keeps the last scores, which still hold.
  const scored = (outcomes ?? []).flatMap((item) => (item.score === null ? [] : [{ ...item, score: item.score }]));
  const bestMatch = pickBestOutcomeMatch(scored);
  // Cross-module action: the threat, seen in OpenCTI or simulated in OpenAEV, quantified here.
  const quantify = bestMatch === null ? null : <ThreatQuantifyAction attackOutcomeId={bestMatch.attackOutcomeId} outcomeName={bestMatch.outcomeName} />;
  const action = (
    <span className="flex items-center gap-2">
      {/* The cross-product emblems come first, before this product's own actions (Sam, 23 Nov 2026). */}
      {pivots}
      {quantify}
      {origin.kind === 'stix-import' && <ThreatActionsMenu threatId={analysis.id} />}
    </span>
  );
  const outcome = bestMatch?.outcomeName;
  const concerning = countConcerningTargets(locations, sectors);

  return (
    <Hero role="region" aria-labelledby={titleId}>
      <HeroHeader
        icon={(
          <Thumbnail elevation={2}>
            <ThreatTypeIcon entityType={analysis.entityType} size={24} />
          </Thumbnail>
        )}
        action={action}
      >
        <div className="flex min-w-0 flex-col gap-1.5">
          {/* A name longer than the room the actions leave keeps its ellipsis and shows whole on hover. */}
          <TooltipHintProvider>
            <TooltipHint hint={analysis.name}>
              <Text as="h1" id={titleId} variant="title-md" className="m-0 truncate">{analysis.name}</Text>
            </TooltipHint>
          </TooltipHintProvider>
          <div className="flex flex-wrap gap-2">
            <ThreatTypeChip entityType={analysis.entityType} />
            {analysis.mitreGroupId && <Chip label={analysis.mitreGroupId} />}
          </div>
        </div>
      </HeroHeader>
      <HeroBody className="flex-wrap items-center">
        <HeroStat
          icon="activity"
          severity={activityStatSeverity(activityStatus)}
          value={threatActivityStatusLabel(activityStatus)}
          label={date === null ? t`Observed activity` : t`Last activity observed: ${date}`}
        />
        {bestMatch !== null && outcome !== undefined && (
          <HeroStat icon="custom/target" value={formatFractionAsPercent(bestMatch.score, 0)} label={t`Best match: ${outcome}`} />
        )}
        {/* Scores in hand and none matching is an answer; only a pending or failed read leaves the figure out. */}
        {outcomes !== undefined && bestMatch === null && <HeroStat icon="custom/target" value={t({ message: 'None', context: 'attack outcome' })} label={t`Best match`} />}
        <HeroStat
          icon="map-pin"
          value={concerning}
          label={plural(concerning, { one: 'country or sector concerns you', other: 'countries and sectors concern you' })}
        />
        <KpiTile
          isLast
          mark={<ResourceLevelGauge value={analysis.resourceLevel} decorative />}
          value={analysis.resourceLevel === null ? EMPTY_VALUE : resourceLevelLabel(analysis.resourceLevel)}
          caption={t`Resource level`}
        />
      </HeroBody>
    </Hero>
  );
};
