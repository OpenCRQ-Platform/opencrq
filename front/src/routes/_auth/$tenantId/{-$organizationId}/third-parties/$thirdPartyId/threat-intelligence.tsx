import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ThirdPartyThreatIntelligenceTab } from '../../../../../../features';
import { useTRPC } from '../../../../../../lib';
import { Route as ThirdPartyRoute } from '../$thirdPartyId';

const ThirdPartyThreatIntelligencePage = () => {
  const trpc = useTRPC();
  const { thirdParty: initialData } = ThirdPartyRoute.useLoaderData();
  const { data: thirdParty } = useQuery(trpc.thirdParties.getThirdParty.queryOptions({ id: initialData.id }, { initialData }));
  if (!thirdParty) {
    return null;
  }
  return <ThirdPartyThreatIntelligenceTab thirdParty={thirdParty} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/threat-intelligence')({
  loader: () => ({ crumb: t`Threat intelligence` }),
  component: ThirdPartyThreatIntelligencePage,
});
