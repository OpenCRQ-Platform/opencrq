import { createFileRoute } from '@tanstack/react-router';
import { FindingSourcesDataTable } from '../../../../../../../features';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/settings/security/finding-sources/')({
  component: () => <FindingSourcesDataTable />,
});
