import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { SupplierXtmOneTab } from '../../../../../../features';
import { Route as SupplierRoute } from '../$supplierId';

const SupplierXtmOnePage = () => {
  const { supplier } = SupplierRoute.useLoaderData();
  return <SupplierXtmOneTab supplierId={supplier.id} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/suppliers/$supplierId/xtm-one')({
  loader: () => ({ crumb: t`XTM One` }),
  component: SupplierXtmOnePage,
});
