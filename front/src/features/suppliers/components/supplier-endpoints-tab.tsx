import { Button, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { SupplierPostQuantum } from './supplier-post-quantum';
import type { Supplier, SupplierEndpoint as Endpoint } from './supplier-types';
import { AssetName } from '../../../components/shared/asset-name';
import { SectionCard } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { getAssetCategoryLabel } from '../../../utils';
import { LinkRoleChips } from '../../asset-dependencies/components/link-role-display';
import { SupplierEndpointsDrawer } from './supplier-endpoints-drawer';
import { EndpointMisconfigurationsCell, EndpointVerdictCell } from './supplier-post-quantum';

interface EndpointsCardProps {
  endpoints: Array<Endpoint> | undefined,
  isLoading: boolean,
  postQuantum: SupplierPostQuantum | undefined,
  onManage: () => void,
}

const EndpointsCard: FunctionComponent<EndpointsCardProps> = ({ endpoints, isLoading, postQuantum, onManage }) => {
  const navigate = useNavigate();
  const count = endpoints?.length ?? 0;
  const postQuantumById = new Map((postQuantum?.endpoints ?? []).map((endpoint) => [endpoint.id, endpoint]));
  const columns: Array<ColumnDefWithOptionsHeader<Endpoint, unknown>> = [
    {
      id: 'name',
      header: t`Endpoint`,
      size: 260,
      accessorFn: (row) => row.name ?? row.derivedName ?? '',
      cell: ({ row }): ReactElement => <AssetName name={row.original.name} derivedName={row.original.derivedName} className="font-medium" />,
    },
    {
      id: 'category',
      header: t`Category`,
      size: 160,
      accessorFn: (row) => getAssetCategoryLabel(row.categoryId),
    },
    {
      id: 'postQuantumVerdict',
      header: t`Post-quantum TLS check`,
      size: 200,
      enableSorting: false,
      cell: ({ row }): ReactElement => <EndpointVerdictCell endpoint={postQuantumById.get(row.original.id)} />,
    },
    {
      id: 'misconfigurations',
      header: t`Open misconfigurations`,
      size: 300,
      enableSorting: false,
      cell: ({ row }): ReactElement => <EndpointMisconfigurationsCell endpoint={postQuantumById.get(row.original.id)} />,
    },
    {
      id: 'data',
      header: t`Data it transmits or stores`,
      size: 420,
      enableSorting: false,
      accessorFn: (row) => row.dataLinks.map((link) => link.primaryAssetName).join(', '),
      cell: ({ row }): ReactElement => (row.original.dataLinks.length === 0
        ? <EmptyValue />
        : (
          <ul className="flex flex-col gap-1">
            {row.original.dataLinks.map((link) => (
              <li key={link.primaryAssetId} className="flex flex-wrap items-center gap-2">
                <span>{link.primaryAssetName}</span>
                <LinkRoleChips roles={link.roles} />
              </li>
            ))}
          </ul>
        )),
    },
  ];

  return (
    <SectionCard
      title={plural(count, { one: '# endpoint', other: '# endpoints' })}
      titleVariant="inside"
      headerAction={<Button priority="secondary" size="sm" onClick={onManage}><Trans>Manage endpoints</Trans></Button>}
    >
      <DataPageLayout
        data={endpoints ?? []}
        columns={columns}
        isLoading={isLoading}
        storageKey="supplierEndpoints"
        hidePagination
        onClickRow={(row) => {
          void navigate({
            to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId',
            params: (prev) => ({ tenantId: prev.tenantId ?? '', organizationId: prev.organizationId, supportingAssetId: row.original.id }),
          });
        }}
        emptyState={(
          <Text variant="content-base" className="text-default-secondary">
            <Trans>No endpoint yet. Choose the supplier's endpoints among the assets synchronised from OpenAEV.</Trans>
          </Text>
        )}
      />
    </SectionCard>
  );
};

export const SupplierEndpointsTab: FunctionComponent<{ supplier: Supplier }> = ({ supplier }) => {
  const trpc = useTRPC();
  const [isEndpointsOpen, setEndpointsOpen] = useState(false);
  const { data: endpoints, isLoading } = useQuery(trpc.suppliers.getSupplierEndpoints.queryOptions({ supplierId: supplier.id }));
  const { data: postQuantum } = useQuery(trpc.crqIndicators.getSupplierPostQuantum.queryOptions({ supplierId: supplier.id }));

  return (
    <>
      <EndpointsCard endpoints={endpoints} isLoading={isLoading} postQuantum={postQuantum ?? undefined} onManage={() => setEndpointsOpen(true)} />
      <SupplierEndpointsDrawer
        open={isEndpointsOpen}
        onClose={() => setEndpointsOpen(false)}
        supplierId={supplier.id}
        endpoints={endpoints ?? []}
      />
    </>
  );
};
