import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { Button, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ReceivedPrimaryAsset } from '../suppliers-utils';
import type { SupplierPostQuantum } from './supplier-post-quantum';
import { AssetName } from '../../../components/shared/asset-name';
import { CardField, DescriptionField, DetailPageLayout, InfoField, SectionCard } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate, getAssetCategoryLabel } from '../../../utils';
import { LinkRoleChips } from '../../asset-dependencies/components/link-role-display';
import { HiddenThreatsHint } from '../../threats/components/hidden-threats-notice';
import { receivedPrimaryAssets } from '../suppliers-utils';
import { SensitivityLifetimeValue } from '../../primary-assets/components/sensitivity-lifetime-value';
import { SupplierEndpointsDrawer } from './supplier-endpoints-drawer';
import { SupplierFormDrawer } from './supplier-form-drawer';
import { AskTheSupplierCard, EndpointMisconfigurationsCell, EndpointVerdictCell } from './supplier-post-quantum';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
type Supplier = NonNullable<RouterOutputs['suppliers']['getSupplier']>;
type Endpoint = RouterOutputs['suppliers']['getSupplierEndpoints'][number];

const CompromiseSignalCard: FunctionComponent<{ supplier: Supplier }> = ({ supplier }) => {
  const trpc = useTRPC();
  const { data: signal } = useQuery(trpc.suppliers.getSupplierCompromiseSignal.queryOptions({ supplierId: supplier.id }));

  return (
    <SectionCard title={t`Compromise signal`} titleVariant="inside" titleAdornment={<HiddenThreatsHint />}>
      {supplier.openctiOrganizationStixId === null && (
        <Text variant="content-base" className="text-default-secondary">
          <Trans>Match the supplier to an organization of the threat intelligence to see whether it is named as a victim.</Trans>
        </Text>
      )}
      {supplier.openctiOrganizationStixId !== null && signal && (
        <>
          <div className="grid grid-cols-3 gap-4">
            <InfoField title={t`Times named as a victim`} value={String(signal.count)} />
            <InfoField title={t`First named`} value={signal.firstAt === null ? null : formatDate(signal.firstAt)} />
            <InfoField title={t`Last named`} value={signal.lastAt === null ? null : formatDate(signal.lastAt)} />
          </div>
          {signal.latestClaims.length > 0 && (
            <CardField title={t`Latest`}>
              <ul className="flex flex-col gap-1">
                {signal.latestClaims.map((claim) => (
                  <li key={claim.stixId} className="flex justify-between gap-4">
                    <span>{claim.threatName ?? <EmptyValue />}</span>
                    <span className="text-default-secondary">{claim.at === null ? <EmptyValue /> : formatDate(claim.at)}</span>
                  </li>
                ))}
              </ul>
            </CardField>
          )}
        </>
      )}
    </SectionCard>
  );
};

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
            params: (prev) => ({ tenantId: prev.tenantId!, organizationId: prev.organizationId, supportingAssetId: row.original.id }),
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

const ReceivedDataCard: FunctionComponent<{ received: Array<ReceivedPrimaryAsset> }> = ({ received }) => {
  const navigate = useNavigate();
  const columns: Array<ColumnDefWithOptionsHeader<ReceivedPrimaryAsset, unknown>> = [
    { id: 'name', accessorKey: 'name', header: t`Primary asset`, size: 240 },
    { id: 'organizationName', accessorKey: 'organizationName', header: t`Risk scope`, size: 180 },
    {
      id: 'sensitivityLifetime',
      accessorFn: (row) => row.sensitivityLifetimeYears ?? undefined,
      sortUndefined: 'last',
      header: t`Sensitivity lifetime`,
      size: 160,
      cell: ({ row }): ReactElement => <SensitivityLifetimeValue years={row.original.sensitivityLifetimeYears} />,
    },
    {
      id: 'roles',
      header: t`Received as`,
      size: 220,
      enableSorting: false,
      cell: ({ row }): ReactElement => <LinkRoleChips roles={row.original.roles} />,
    },
    {
      id: 'endpoints',
      header: t`Through`,
      size: 260,
      enableSorting: false,
      cell: ({ row }): ReactElement => (
        <span className="flex flex-wrap gap-x-2">
          {row.original.endpoints.map((endpoint) => <AssetName key={endpoint.id} name={endpoint.name} derivedName={endpoint.derivedName} />)}
        </span>
      ),
    },
  ];

  return (
    <SectionCard title={t`Data it receives or stores`} titleVariant="inside">
      <DataPageLayout
        data={received}
        columns={columns}
        storageKey="supplierReceivedData"
        hidePagination
        onClickRow={(row) => {
          void navigate({
            to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId',
            params: (prev) => ({ tenantId: prev.tenantId!, organizationId: row.original.organizationId, primaryAssetId: row.original.id }),
          });
        }}
        emptyState={(
          <Text variant="content-base" className="text-default-secondary">
            <Trans>No primary asset's data reaches this supplier: link its endpoints to the primary assets they transmit or store.</Trans>
          </Text>
        )}
      />
    </SectionCard>
  );
};

export const SupplierPage: FunctionComponent<{ supplier: Supplier }> = ({ supplier }) => {
  const trpc = useTRPC();
  const [isEditOpen, setEditOpen] = useState(false);
  const [isEndpointsOpen, setEndpointsOpen] = useState(false);
  const { data: endpoints, isLoading } = useQuery(trpc.suppliers.getSupplierEndpoints.queryOptions({ supplierId: supplier.id }));
  const { data: postQuantum, isLoading: isPostQuantumLoading } = useQuery(trpc.crqIndicators.getSupplierPostQuantum.queryOptions({ supplierId: supplier.id }));

  return (
    <>
      <DetailPageLayout
        title={supplier.name}
        actions={<Button onClick={() => setEditOpen(true)}><Trans>Edit</Trans></Button>}
      >
        <div className="grid grid-cols-2 items-start gap-6">
          <SectionCard title={t`Details`} titleVariant="inside">
            <DescriptionField title={t`Description`} value={supplier.description} />
            <InfoField title={t`Threat intelligence organization`} value={supplier.organizationName ?? supplier.openctiOrganizationStixId} />
          </SectionCard>
          <CompromiseSignalCard supplier={supplier} />
        </div>
        <EndpointsCard endpoints={endpoints} isLoading={isLoading} postQuantum={postQuantum ?? undefined} onManage={() => setEndpointsOpen(true)} />
        <AskTheSupplierCard readout={postQuantum ?? undefined} isLoading={isPostQuantumLoading} />
        <ReceivedDataCard received={receivedPrimaryAssets(endpoints ?? [])} />
      </DetailPageLayout>
      <SupplierFormDrawer open={isEditOpen} onClose={() => setEditOpen(false)} supplier={supplier} />
      <SupplierEndpointsDrawer
        open={isEndpointsOpen}
        onClose={() => setEndpointsOpen(false)}
        supplierId={supplier.id}
        endpoints={endpoints ?? []}
      />
    </>
  );
};
