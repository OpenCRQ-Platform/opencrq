import { Skeleton, SkeletonGroup } from '@filigran/design-system';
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
    <span className="txt-sub-content text-muted-foreground">{label}</span>
    {pending ? <Skeleton className="h-4 w-8" /> : <span className="txt-body2 font-medium">{value ?? EMPTY_VALUE}</span>}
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
      <p className="txt-mini mt-2 text-muted-foreground">
        <Trans>Run date: {runDate}</Trans>
      </p>
    )}
  </SectionCard>
);
