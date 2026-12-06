import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ReceivedPrimaryAsset } from '../third-parties-utils';
import type { ThirdParty } from './third-party-types';
import { AssetName } from '../../../components/shared/asset-name';
import { SectionCard } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { useTRPC } from '../../../lib';
import { LinkRoleChips } from '../../asset-dependencies/components/link-role-display';
import { SensitivityLifetimeValue } from '../../primary-assets/components/sensitivity-lifetime-value';
import { receivedPrimaryAssets } from '../third-parties-utils';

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
        storageKey="thirdPartyReceivedData"
        hidePagination
        onClickRow={(row) => {
          void navigate({
            to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId',
            params: (prev) => ({ tenantId: prev.tenantId ?? '', organizationId: row.original.organizationId, primaryAssetId: row.original.id }),
          });
        }}
        emptyState={(
          <Text variant="content-base" className="text-default-secondary">
            <Trans>No primary asset's data reaches this third party: link its endpoints to the primary assets they transmit or store.</Trans>
          </Text>
        )}
      />
    </SectionCard>
  );
};

export const ThirdPartyReceivedDataTab: FunctionComponent<{ thirdParty: ThirdParty }> = ({ thirdParty }) => {
  const trpc = useTRPC();
  const { data: endpoints } = useQuery(trpc.thirdParties.getThirdPartyEndpoints.queryOptions({ thirdPartyId: thirdParty.id }));
  return <ReceivedDataCard received={receivedPrimaryAssets(endpoints ?? [])} />;
};
