import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound, Outlet } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { EntityUnavailable } from '../../../../../components/layout';
import { SupplierPage } from '../../../../../features';
import { readByAddress, trpcClient, useTRPC } from '../../../../../lib';

const SupplierNotFound = () => (
  <EntityUnavailable
    title={t`Supplier unavailable`}
    description={t`This supplier has been deleted or is no longer accessible.`}
    listLabel={t`See all suppliers`}
    listLink={linkOptions({ from: '/$tenantId/{-$organizationId}/suppliers/$supplierId', to: '..' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/suppliers/$supplierId')({
  loader: async ({ params }) => {
    const supplier = await readByAddress(trpcClient.suppliers.getSupplier.query({ id: params.supplierId }));
    if (!supplier) {
      throw notFound();
    }
    return { supplier, crumb: supplier.name };
  },
  notFoundComponent: SupplierNotFound,
  component: function SupplierLayout() {
    const trpc = useTRPC();
    const { supplier: initialData } = Route.useLoaderData();
    const { data: supplier } = useQuery(trpc.suppliers.getSupplier.queryOptions({ id: initialData.id }, { initialData }));
    if (!supplier) {
      throw notFound();
    }
    return (
      <SupplierPage supplier={supplier}>
        <Outlet />
      </SupplierPage>
    );
  },
});
