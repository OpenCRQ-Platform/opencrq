import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { MeasurementRulesDataTable } from '../../../../../../../features/measurement-rules';
import { measurementRulesListSearchSchema } from '../../../../../../../features/measurement-rules/measurement-rules-list-search';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/settings/engine/measurement-rules/')({
  validateSearch: measurementRulesListSearchSchema,
  loader: () => ({ crumb: t`Measurement Rules` }),
  component: MeasurementRulesDataTable,
});
