import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { CapabilityOverviewContent } from '../../../../../../features/controls/capability/components/capability-overview';
import { capabilityOverviewSearchSchema } from '../../../../../../features/controls/capability/capability-overview-list-search';
import { Route as ControlRoute } from './route';

const CapabilityOverviewPage = () => {
  const { capability } = ControlRoute.useLoaderData();
  const { layer } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  return (
    <CapabilityOverviewContent
      capability={capability}
      openLayerId={layer}
      onOpenLayer={(layerId) => void navigate({ search: { layer: layerId }, replace: true })}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/controls/$controlId/overview')({
  validateSearch: capabilityOverviewSearchSchema,
  loader: () => ({ crumb: t`Overview` }),
  component: CapabilityOverviewPage,
});
