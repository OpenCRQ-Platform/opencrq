import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound } from '@tanstack/react-router';
import { LossDriverDetail } from '../../../../../../../features';
import { readByAddress, trpcClient } from '../../../../../../../lib';
import { EntityUnavailable } from '../../../../../../../components/layout';

const RouteComponent = () => {
  const { lossDriver: initialData } = Route.useLoaderData();
  return <LossDriverDetail initialData={initialData} />;
};

const LossDriverNotFound = () => (
  <EntityUnavailable
    title={t`Loss driver unavailable`}
    description={t`This loss driver has been deleted or is no longer accessible.`}
    listLabel={t`See all loss drivers`}
    listLink={linkOptions({ from: '/$tenantId/{-$organizationId}/settings/taxonomies/loss-drivers/$lossDriverId', to: '..' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/settings/taxonomies/loss-drivers/$lossDriverId')({
  loader: async ({ params }) => {
    const lossDriver = await readByAddress(trpcClient.lossDrivers.getLossDriver.query({ id: params.lossDriverId }));
    if (!lossDriver) {
      throw notFound();
    }
    return { lossDriver, crumb: lossDriver.name };
  },
  component: RouteComponent,
  notFoundComponent: LossDriverNotFound,
});
