import { Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { ObservationSource } from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import { CutText } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { GapIcon } from '../../../components/ui/gap-icon';
import { cn } from '../../../utils';
import { ReportingSourceLabel } from '../../integrations/components/source-stack';
import { observationSourceSlug } from '../observations-utils';

export type EvidenceObservations = NonNullable<inferRouterOutputs<TRPCRouter>['supportingAssets']['listEvidenceObservations']>;
export type Observation = EvidenceObservations['observations'][number];

/** A closed observation stays listed, greyed: a reader checks what each source closed too. */
export const Muted: FunctionComponent<{ closed: boolean, children: ReactNode }> = ({ closed, children }) => (
  <span className={cn('flex min-w-0 items-center', closed && 'opacity-60')}>{children}</span>
);

/** `person` names who entered a hand entry, which has no source of its own to show. */
export const ObservationSourceMark: FunctionComponent<{ source: ObservationSource, person?: string | null }> = ({ source, person }) => {
  if (source === 'manual') {
    return (
      <span title={t`Added by hand`} className="flex min-w-0 items-center gap-1.5">
        <GapIcon name="user-round" size={16} className="shrink-0 text-default-secondary" aria-label={t`Added by hand`} />
        {person != null && <CutText value={person} />}
      </span>
    );
  }
  const slug = observationSourceSlug(source);
  if (slug === null) {
    return (
      <span title={t`Deleted connector`} className="flex">
        <Icon name="circle-alert" size={16} className="text-default-secondary" aria-label={t`Deleted connector`} />
      </span>
    );
  }
  return <ReportingSourceLabel source={slug} />;
};

export const valueCell = (value: string | null, closed: boolean): ReactElement => (
  <Muted closed={closed}>{value === null ? <EmptyValue /> : <CutText value={value} />}</Muted>
);
