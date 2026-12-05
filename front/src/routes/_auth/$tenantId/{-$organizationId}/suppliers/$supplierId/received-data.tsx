import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { SupplierReceivedDataTab } from '../../../../../../features';
import { useTRPC } from '../../../../../../lib';
import { Route as SupplierRoute } from '../$supplierId';

const SupplierReceivedDataPage = () => {
  const trpc = useTRPC();
  const { supplier: initialData } = SupplierRoute.useLoaderData();
  const { data: supplier } = useQuery(trpc.suppliers.getSupplier.queryOptions({ id: initialData.id }, { initialData }));
  if (!supplier) {
    return null;
  }
  return <SupplierReceivedDataTab supplier={supplier} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/suppliers/$supplierId/received-data')({
  loader: () => ({ crumb: t`Received data` }),
  component: SupplierReceivedDataPage,
});
