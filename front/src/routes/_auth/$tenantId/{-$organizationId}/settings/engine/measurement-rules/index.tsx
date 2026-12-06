import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { MeasurementRulesDataTable } from '../../../../../../../features/measurement-rules';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/settings/engine/measurement-rules/')({
  loader: () => ({ crumb: t`Measurement Rules` }),
  component: MeasurementRulesDataTable,
});
