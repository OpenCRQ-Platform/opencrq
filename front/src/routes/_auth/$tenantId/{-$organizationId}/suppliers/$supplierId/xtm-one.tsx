import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { SupplierXtmOneTab } from '../../../../../../features';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/suppliers/$supplierId/xtm-one')({
  loader: () => ({ crumb: t`XTM One` }),
  component: SupplierXtmOneTab,
});
