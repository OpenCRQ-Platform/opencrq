import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { Supplier } from './supplier-types';
import { CardField, InfoField, SectionCard } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { HiddenThreatsHint } from '../../threats/components/hidden-threats-notice';

export const SupplierThreatIntelligenceTab: FunctionComponent<{ supplier: Supplier }> = ({ supplier }) => {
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
          {signal.latestClaims.length > 0 && (
            <CardField title={t`Latest`}>
              <ul className="flex flex-col gap-1">
                {signal.latestClaims.map((claim) => (
                  <li key={claim.stixId} className="flex justify-between gap-4">
                    <span>{claim.threatName ?? <EmptyValue />}</span>
                    <span className="text-default-secondary">{claim.at === null ? <EmptyValue /> : formatDate(claim.at)}</span>
                  </li>
                ))}
              </ul>
            </CardField>
          )}
        </>
      )}
    </SectionCard>
  );
};
