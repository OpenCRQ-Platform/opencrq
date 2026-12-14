import { Chip } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { CardField, InfoField, SectionCard } from '../../../../../../components/shared';
import { EmptyValue } from '../../../../../../components/ui/empty-value';
import { businessResourceName } from '../../../../../../features/business-value-categories';
import { EffectiveSecurityNeedsFields } from '../../../../../../features/primary-assets/components/effective-security-needs';
import { formatDuration } from '../../../../../../features/primary-assets/primary-asset-fields-labels';
import { useTRPC } from '../../../../../../lib';
import { Route as PrimaryAssetRoute } from '../$primaryAssetId';

const DurationValue: FunctionComponent<{ minutes: number | null }> = ({ minutes }) => (
  minutes === null
    ? <p className="text-default-secondary">{t`Not set`}</p>
    : <p>{formatDuration(minutes)}</p>
);

const LifetimeValue: FunctionComponent<{ years: number | null }> = ({ years }) => (
  years === null
    ? <p className="text-default-secondary">{t`Not set`}</p>
    : <p>{plural(years, { one: '# year', other: '# years' })}</p>
);

const PrimaryAssetOverviewPage = () => {
  const trpc = useTRPC();
  const { primaryAsset: initialData } = PrimaryAssetRoute.useLoaderData();
  const { data: primaryAsset } = useQuery(trpc.primaryAssets.getPrimaryAsset.queryOptions(
    { id: initialData.id },
    { initialData },
  ));

  if (!primaryAsset) {
    return null;
  }

  return (
    <div className="grid grid-cols-2 gap-6 items-start">
      <SectionCard title={t`Asset detail`}>
        <CardField title={t`Description`}>
          <p className="whitespace-pre-wrap break-words">{primaryAsset.description ?? <EmptyValue />}</p>
        </CardField>
      </SectionCard>
      <SectionCard title={t`Information`}>
        <div className="grid grid-cols-2 gap-4">
          <InfoField title={t`Reference`} value={primaryAsset.reference} />
          <InfoField title={t`Business function`} value={primaryAsset.businessFunction} />
          <InfoField title={t`Owner`} value={primaryAsset.owner?.name} />
        </div>
        {primaryAsset.businessValueCategories.length > 0 && (
          <CardField title={t`Business resources`}>
            <div className="flex flex-wrap gap-2">
              {primaryAsset.businessValueCategories.map((category) => (
                <Chip key={category.id} label={businessResourceName(category)} />
              ))}
            </div>
          </CardField>
        )}
      </SectionCard>
      <SectionCard title={t`Security needs`}>
        <EffectiveSecurityNeedsFields needs={primaryAsset.effectiveNeeds} categories={primaryAsset.businessValueCategories} />
        <CardField title={t`Sensitivity lifetime`}>
          <LifetimeValue years={primaryAsset.sensitivityLifetimeYears} />
        </CardField>
      </SectionCard>
      <SectionCard title={t`Recovery objectives`}>
        <div className="grid grid-cols-3 gap-4">
          <CardField title={t`RTO`}><DurationValue minutes={primaryAsset.rtoMinutes} /></CardField>
          <CardField title={t`RPO`}><DurationValue minutes={primaryAsset.rpoMinutes} /></CardField>
          <CardField title={t`MTPD`}><DurationValue minutes={primaryAsset.mtpdMinutes} /></CardField>
        </div>
      </SectionCard>
    </div>
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/overview')({
  loader: () => ({ crumb: t`Overview` }),
  component: PrimaryAssetOverviewPage,
});
