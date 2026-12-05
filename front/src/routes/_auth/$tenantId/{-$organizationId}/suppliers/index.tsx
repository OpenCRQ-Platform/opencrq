import { createFileRoute } from '@tanstack/react-router';
import { SuppliersDataTable } from '../../../../../features';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/suppliers/')({
  component: SuppliersDataTable,
});
