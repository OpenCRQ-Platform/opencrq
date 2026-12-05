import { t } from '@lingui/core/macro';
import { createFileRoute, Outlet } from '@tanstack/react-router';

const RouteComponent = () => <Outlet />;

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/suppliers')({
  component: RouteComponent,
  loader: () => ({ crumb: t`Suppliers` }),
});
