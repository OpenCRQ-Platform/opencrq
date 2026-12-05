import { Chip, Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { TopControlToImprove } from '../../use-scenario-control-rows';
import { ControlIdPill, SectionCard } from '../../../../components/shared';
import { formatDollar } from '../../../../utils';
import { ControlEvolutionBadges } from '../control-evolution-badges';
import { ScenarioMixturePendingNotice } from '../scenario-mixture-pending-notice';
import { NoDataOverlay } from './no-data-overlay';

const SKELETON_ROWS = 3;

// Each placeholder isolates a single axis (or the deploy step), stepping one notch, mirroring the real suggestions.
const PLACEHOLDER_ROWS: Array<TopControlToImprove> = [
  { controlId: '1', externalId: 'PAM', name: 'Privileged Access Management', controlKind: 'capability', dimension: 'strength', currentStrength: 'L2', upgradedStrength: 'L3', currentCoverage: 'L2', upgradedCoverage: 'L2', aleReduction: 48000 },
  { controlId: '2', externalId: 'IDP', name: 'Identity Platform (IdP, SSO, MFA, Conditional Access)', controlKind: 'capability', dimension: 'deploy', currentStrength: 'L0', upgradedStrength: 'L1', currentCoverage: 'L0', upgradedCoverage: 'L1', aleReduction: 31000 },
  { controlId: '3', externalId: 'ITDR', name: 'Identity Threat Detection and Response', controlKind: 'capability', dimension: 'coverage', currentStrength: 'L1', upgradedStrength: 'L1', currentCoverage: 'L1', upgradedCoverage: 'L2', aleReduction: 19000 },
];

interface TopControlsCardProps {
  topControlsToImprove: Array<TopControlToImprove>,
  isLoading: boolean,
  hasWhatIfData: boolean,
  isMixturePending: boolean,
}

const ControlRow: FunctionComponent<{ control: TopControlToImprove }> = ({ control }) => (
  <div className="flex items-center justify-between gap-2">
    <span className="flex min-w-0 items-center gap-2">
      <ControlIdPill externalId={control.externalId} size="compact" />
      <Text as="span" variant="content-compact" className="min-w-0 truncate">{control.name}</Text>
    </span>
    <div className="flex shrink-0 items-center gap-3">
      {control.measured?.kind === 'fix-failing'
        ? <Chip label={plural(control.measured.failingAssets, { one: 'Fix # failing asset', other: 'Fix # failing assets' })} />
        : (
          <ControlEvolutionBadges
            dimension={control.dimension}
            currentStrength={control.currentStrength}
            upgradedStrength={control.upgradedStrength}
            currentCoverage={control.currentCoverage}
            upgradedCoverage={control.upgradedCoverage}
            controlExternalId={control.externalId}
          />
        )}
      <Text as="span" variant="content-compact" className="whitespace-nowrap text-feedback-success-primary">
        -{formatDollar(control.aleReduction)}
      </Text>
    </div>
  </div>
);

const TopControlsBody: FunctionComponent<Omit<TopControlsCardProps, 'isMixturePending'>> = ({ topControlsToImprove, isLoading, hasWhatIfData }) => {
  if (isLoading) {
    return (
      <SkeletonGroup loading label={t`Loading`} className="contents">
        {Array.from({ length: SKELETON_ROWS }).map((_, i) => (
          <div key={i} className="flex items-center justify-between">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-12" />
          </div>
        ))}
      </SkeletonGroup>
    );
  }
  return (hasWhatIfData ? topControlsToImprove : PLACEHOLDER_ROWS).map((control) => (
    <ControlRow key={`${control.controlId}-${control.measured?.kind ?? control.dimension}`} control={control} />
  ));
};

export const TopControlsCard: FunctionComponent<TopControlsCardProps> = ({ topControlsToImprove, isLoading, hasWhatIfData, isMixturePending }) => (
  <SectionCard title={t`Top Controls to Improve`} cardClassName="relative h-full overflow-hidden p-4">
    {isMixturePending
      ? <ScenarioMixturePendingNotice />
      : (
        <>
          {!isLoading && !hasWhatIfData && <NoDataOverlay />}
          <TopControlsBody topControlsToImprove={topControlsToImprove} isLoading={isLoading} hasWhatIfData={hasWhatIfData} />
        </>
      )}
  </SectionCard>
);
