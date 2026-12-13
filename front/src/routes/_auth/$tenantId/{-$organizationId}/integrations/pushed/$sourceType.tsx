import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound } from '@tanstack/react-router';
import { scopePath } from '../../../../../../utils';
import { pushedSourceName, PushedSourcePage } from '../../../../../../features/integrations';
import { readByAddress, trpcClient } from '../../../../../../lib';
import { EntityUnavailable } from '../../../../../../components/layout';

const RouteComponent = () => {
  const { sourceType } = Route.useParams();
  return <PushedSourcePage sourceType={sourceType} />;
};

const PushedSourceNotFound = () => (
  <EntityUnavailable
    title={t`Connector unavailable`}
    description={t`This connector has been deleted or is no longer accessible.`}
    listLabel={t`See all integrations`}
    listLink={linkOptions({ from: '/$tenantId/{-$organizationId}/integrations/pushed/$sourceType', to: '../../deployed' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/integrations/pushed/$sourceType')({
  component: RouteComponent,
  notFoundComponent: PushedSourceNotFound,
  loader: async ({ params }) => {
    const source = await readByAddress(trpcClient.findingSources.getPushedSource.query({ sourceType: params.sourceType }));
    if (source === null) {
      throw notFound();
    }
    return {
      ancestorCrumbs: [{ label: t`Deployed`, to: scopePath(params.tenantId, params.organizationId, 'integrations/deployed') }],
      crumb: pushedSourceName(source),
    };
  },
});
