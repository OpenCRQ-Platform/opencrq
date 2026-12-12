import { createFileRoute } from '@tanstack/react-router';
import { ControlUniqueFindings } from '../../../../../../../features/controls/capability/components/control-unique-findings';
import { Route as ControlRoute } from '../route';

const ControlUniqueFindingsPage = () => {
  const { capability } = ControlRoute.useLoaderData();
  return <ControlUniqueFindings capability={capability} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/controls/$controlId/findings/unique')({
  component: ControlUniqueFindingsPage,
});
