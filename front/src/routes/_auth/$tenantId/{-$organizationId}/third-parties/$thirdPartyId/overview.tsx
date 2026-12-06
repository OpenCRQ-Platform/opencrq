import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ThirdPartyOverviewTab } from '../../../../../../features';
import { useTRPC } from '../../../../../../lib';
import { Route as ThirdPartyRoute } from '../$thirdPartyId';

const ThirdPartyOverviewPage = () => {
  const trpc = useTRPC();
  const { thirdParty: initialData } = ThirdPartyRoute.useLoaderData();
  const { data: thirdParty } = useQuery(trpc.thirdParties.getThirdParty.queryOptions({ id: initialData.id }, { initialData }));
  if (!thirdParty) {
    return null;
  }
  return <ThirdPartyOverviewTab thirdParty={thirdParty} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/overview')({
  loader: () => ({ crumb: t`Overview` }),
  component: ThirdPartyOverviewPage,
});
