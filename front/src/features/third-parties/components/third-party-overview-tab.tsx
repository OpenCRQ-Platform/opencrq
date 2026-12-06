import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import type { ThirdParty } from './third-party-types';
import { DescriptionField, InfoField, SectionCard } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { HiddenThreatsHint } from '../../threats/components/hidden-threats-notice';
import { thirdPartyRelationshipLabel } from '../third-party-relationship-label';
import { AskTheThirdPartyCard } from './third-party-post-quantum';

const CompromiseSignalSummaryCard: FunctionComponent<{ thirdParty: ThirdParty }> = ({ thirdParty }) => {
  const trpc = useTRPC();
  const { data: signal } = useQuery(trpc.thirdParties.getThirdPartyCompromiseSignal.queryOptions({ thirdPartyId: thirdParty.id }));

  return (
    <SectionCard title={t`Compromise signal`} titleVariant="inside" titleAdornment={<HiddenThreatsHint />}>
      {thirdParty.openctiOrganizationStixId === null && (
        <Text variant="content-base" className="text-default-secondary">
          <Trans>Match the third party to an organization of the threat intelligence to see whether it is named as a victim.</Trans>
        </Text>
      )}
      {thirdParty.openctiOrganizationStixId !== null && signal && (
        <>
          <div className="grid grid-cols-3 gap-4">
            <InfoField title={t`Times named as a victim`} value={String(signal.count)} />
            <InfoField title={t`First named`} value={signal.firstAt === null ? null : formatDate(signal.firstAt)} />
            <InfoField title={t`Last named`} value={signal.lastAt === null ? null : formatDate(signal.lastAt)} />
          </div>
          <Link
            from="/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/overview"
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

export const ThirdPartyOverviewTab: FunctionComponent<{ thirdParty: ThirdParty }> = ({ thirdParty }) => {
  const trpc = useTRPC();
  const { data: postQuantum, isLoading } = useQuery(trpc.crqIndicators.getThirdPartyPostQuantum.queryOptions({ thirdPartyId: thirdParty.id }));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 items-start gap-6">
        <SectionCard title={t`Details`} titleVariant="inside">
          <InfoField title={t`Relationship`} value={thirdPartyRelationshipLabel(thirdParty.relationship)} />
          <InfoField title={t`Domains`} value={thirdParty.domains.length === 0 ? null : thirdParty.domains.join(', ')} />
          <DescriptionField title={t`Description`} value={thirdParty.description} />
          <InfoField title={t`Threat intelligence organization`} value={thirdParty.organizationName ?? thirdParty.openctiOrganizationStixId} />
        </SectionCard>
        <CompromiseSignalSummaryCard thirdParty={thirdParty} />
      </div>
      <AskTheThirdPartyCard readout={postQuantum ?? undefined} isLoading={isLoading} />
    </div>
  );
};
