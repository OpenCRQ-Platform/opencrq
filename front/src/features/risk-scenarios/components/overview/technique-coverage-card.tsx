import { Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactNode } from 'react';
import { SectionCard } from '../../../../components/shared';
import { EMPTY_VALUE } from '../../../../utils/empty-value';

type TechniqueCoverageCardProps = {
  /** The latest run is still loading; once loaded, a null count means no run holds it. */
  pending: boolean,
  techniqueCount: number | null,
  coveredTechniqueCount: number | null,
  runDate: string | null,
};

const CoverageRow: FunctionComponent<{ label: ReactNode, value: number | null, pending: boolean }> = ({ label, value, pending }) => (
  <div className="flex items-center justify-between">
    <Text as="span" variant="content-compact" className="text-default-secondary">{label}</Text>
    {pending ? <Skeleton className="h-4 w-8" /> : <Text as="span" variant="content-compact-medium">{value ?? EMPTY_VALUE}</Text>}
  </div>
);

export const TechniqueCoverageCard: FunctionComponent<TechniqueCoverageCardProps> = ({ pending, techniqueCount, coveredTechniqueCount, runDate }) => (
  <SectionCard title={t`Technique Coverage`} className="h-full" cardClassName="flex-1 p-4">
    <SkeletonGroup loading={pending} label={t`Loading`} className="contents">
      <CoverageRow label={<Trans>Total techniques</Trans>} value={techniqueCount} pending={pending} />
      <CoverageRow label={<Trans>Covered by controls</Trans>} value={coveredTechniqueCount} pending={pending} />
      <CoverageRow
        label={<Trans>Uncovered</Trans>}
        value={techniqueCount !== null && coveredTechniqueCount !== null ? techniqueCount - coveredTechniqueCount : null}
        pending={pending}
      />
    </SkeletonGroup>
    {runDate && (
      <Text as="p" variant="content-caption" className="mt-2 text-default-secondary">
        <Trans>Run date: {runDate}</Trans>
      </Text>
    )}
  </SectionCard>
);
