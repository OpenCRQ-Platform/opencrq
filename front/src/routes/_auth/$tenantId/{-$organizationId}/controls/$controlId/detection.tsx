import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { CapabilityFunctionTab } from '../../../../../../features/controls/capability/components/capability-function-tab';
import { capabilityFunctionListSearchSchema } from '../../../../../../features/controls/capability/capability-function-list-search';
import { Route as ControlRoute } from './route';

const CapabilityDetectionPage = () => {
  const { capability } = ControlRoute.useLoaderData();
  const { technique } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  return (
    <CapabilityFunctionTab
      capability={capability}
      capabilityFunction="detect"
      openTechnique={technique}
      onOpenTechnique={(externalId) => void navigate({ search: { technique: externalId }, replace: true })}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/controls/$controlId/detection')({
  validateSearch: capabilityFunctionListSearchSchema,
  loader: () => ({ crumb: t`Detection` }),
  component: CapabilityDetectionPage,
});
