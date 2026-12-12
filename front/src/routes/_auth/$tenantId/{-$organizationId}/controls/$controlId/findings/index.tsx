import { createFileRoute } from '@tanstack/react-router';
import { ControlAllFindings } from '../../../../../../../features/controls/capability/components/control-all-findings';
import { Route as ControlRoute } from '../route';

const ControlAllFindingsPage = () => {
  const { capability } = ControlRoute.useLoaderData();
  return <ControlAllFindings capability={capability} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/controls/$controlId/findings/')({
  component: ControlAllFindingsPage,
});
