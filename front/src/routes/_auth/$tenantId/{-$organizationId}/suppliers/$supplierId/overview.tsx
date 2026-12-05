import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { SupplierOverviewTab } from '../../../../../../features';
import { useTRPC } from '../../../../../../lib';
import { Route as SupplierRoute } from '../$supplierId';

const SupplierOverviewPage = () => {
  const trpc = useTRPC();
  const { supplier: initialData } = SupplierRoute.useLoaderData();
  const { data: supplier } = useQuery(trpc.suppliers.getSupplier.queryOptions({ id: initialData.id }, { initialData }));
  if (!supplier) {
    return null;
  }
  return <SupplierOverviewTab supplier={supplier} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/suppliers/$supplierId/overview')({
  loader: () => ({ crumb: t`Overview` }),
  component: SupplierOverviewPage,
});
