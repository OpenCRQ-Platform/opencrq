import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import type { Supplier } from './supplier-types';
import { DescriptionField, InfoField, SectionCard } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { HiddenThreatsHint } from '../../threats/components/hidden-threats-notice';
import { AskTheSupplierCard } from './supplier-post-quantum';

const CompromiseSignalSummaryCard: FunctionComponent<{ supplier: Supplier }> = ({ supplier }) => {
  const trpc = useTRPC();
  const { data: signal } = useQuery(trpc.suppliers.getSupplierCompromiseSignal.queryOptions({ supplierId: supplier.id }));

  return (
    <SectionCard title={t`Compromise signal`} titleVariant="inside" titleAdornment={<HiddenThreatsHint />}>
      {supplier.openctiOrganizationStixId === null && (
        <Text variant="content-base" className="text-default-secondary">
          <Trans>Match the supplier to an organization of the threat intelligence to see whether it is named as a victim.</Trans>
        </Text>
      )}
      {supplier.openctiOrganizationStixId !== null && signal && (
        <>
          <div className="grid grid-cols-3 gap-4">
            <InfoField title={t`Times named as a victim`} value={String(signal.count)} />
            <InfoField title={t`First named`} value={signal.firstAt === null ? null : formatDate(signal.firstAt)} />
            <InfoField title={t`Last named`} value={signal.lastAt === null ? null : formatDate(signal.lastAt)} />
          </div>
          <Link
            from="/$tenantId/{-$organizationId}/suppliers/$supplierId/overview"
            to="../threat-intelligence"
            className="self-start text-filigran-brand-primary hover:underline focus-visible:underline"
          >
            <Text as="span" variant="content-compact"><Trans>See the Threat intelligence tab</Trans></Text>
          </Link>
        </>
      )}
    </SectionCard>
  );
};

export const SupplierOverviewTab: FunctionComponent<{ supplier: Supplier }> = ({ supplier }) => {
  const trpc = useTRPC();
  const { data: postQuantum, isLoading } = useQuery(trpc.crqIndicators.getSupplierPostQuantum.queryOptions({ supplierId: supplier.id }));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 items-start gap-6">
        <SectionCard title={t`Details`} titleVariant="inside">
          <DescriptionField title={t`Description`} value={supplier.description} />
          <InfoField title={t`Threat intelligence organization`} value={supplier.organizationName ?? supplier.openctiOrganizationStixId} />
        </SectionCard>
        <CompromiseSignalSummaryCard supplier={supplier} />
      </div>
      <AskTheSupplierCard readout={postQuantum ?? undefined} isLoading={isLoading} />
    </div>
  );
};
