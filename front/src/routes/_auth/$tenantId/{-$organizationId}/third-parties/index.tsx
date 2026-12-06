import { createFileRoute } from '@tanstack/react-router';
import { ThirdPartiesDataTable } from '../../../../../features';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/third-parties/')({
  component: ThirdPartiesDataTable,
});
