import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound, Outlet } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { EntityUnavailable } from '../../../../../components/layout';
import { ThirdPartyPage } from '../../../../../features';
import { readByAddress, trpcClient, useTRPC } from '../../../../../lib';

const ThirdPartyNotFound = () => (
  <EntityUnavailable
    title={t`Third party unavailable`}
    description={t`This third party has been deleted or is no longer accessible.`}
    listLabel={t`See all third parties`}
    listLink={linkOptions({ from: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId', to: '..' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/third-parties/$thirdPartyId')({
  loader: async ({ params }) => {
    const thirdParty = await readByAddress(trpcClient.thirdParties.getThirdParty.query({ id: params.thirdPartyId }));
    if (!thirdParty) {
      throw notFound();
    }
    return { thirdParty, crumb: thirdParty.name };
  },
  notFoundComponent: ThirdPartyNotFound,
  component: function ThirdPartyLayout() {
    const trpc = useTRPC();
    const { thirdParty: initialData } = Route.useLoaderData();
    const { data: thirdParty } = useQuery(trpc.thirdParties.getThirdParty.queryOptions({ id: initialData.id }, { initialData }));
    if (!thirdParty) {
      throw notFound();
    }
    return (
      <ThirdPartyPage thirdParty={thirdParty}>
        <Outlet />
      </ThirdPartyPage>
    );
  },
});
