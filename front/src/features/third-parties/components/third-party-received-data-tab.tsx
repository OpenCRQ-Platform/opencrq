import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ReceivedPrimaryAsset } from '../third-parties-utils';
import type { ThirdParty } from './third-party-types';
import { CutText, SectionCard, TooltipHintProvider } from '../../../components/shared';
import { BadgeGroup } from '../../../components/ui/badge-group';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { useTRPC } from '../../../lib';
import { assetNameText } from '../../../utils/asset-name-utils';
import { getLinkRoleLabel } from '../../asset-dependencies/link-role-labels';
import { SensitivityLifetimeValue } from '../../primary-assets/components/sensitivity-lifetime-value';
import { receivedPrimaryAssets } from '../third-parties-utils';

/**
 * Laid out fixed (`DataPageLayout` `fixedColumnWidths`), the widths adding up to the card at a
 * 1080 px screen (796 px), so it never scrolls sideways (Design standards s.3).
 */
const RECEIVED_COLUMN_SIZES = { name: 190, organizationName: 154, sensitivityLifetime: 156, roles: 130, endpoints: 166 } as const;

const ReceivedDataCard: FunctionComponent<{ received: Array<ReceivedPrimaryAsset> }> = ({ received }) => {
  const navigate = useNavigate();
  const unnamed = t`Unnamed asset`;
  const columns: Array<ColumnDefWithOptionsHeader<ReceivedPrimaryAsset, unknown>> = [
    {
      id: 'name',
      accessorKey: 'name',
      header: t`Primary asset`,
      size: RECEIVED_COLUMN_SIZES.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.name} />,
    },
    {
      id: 'organizationName',
      accessorKey: 'organizationName',
      header: t`Risk scope`,
      size: RECEIVED_COLUMN_SIZES.organizationName,
      cell: ({ row }): ReactElement => <CutText value={row.original.organizationName} />,
    },
    {
      id: 'sensitivityLifetime',
      accessorFn: (row) => row.sensitivityLifetimeYears ?? undefined,
      sortUndefined: 'last',
      header: t`Sensitivity lifetime`,
      size: RECEIVED_COLUMN_SIZES.sensitivityLifetime,
      cell: ({ row }): ReactElement => <SensitivityLifetimeValue years={row.original.sensitivityLifetimeYears} />,
    },
    {
      id: 'roles',
      header: t`Received as`,
      size: RECEIVED_COLUMN_SIZES.roles,
      enableSorting: false,
      cell: ({ row }): ReactElement => <BadgeGroup items={row.original.roles.map((role) => ({ title: getLinkRoleLabel(role) }))} />,
    },
    {
      id: 'endpoints',
      header: t`Through`,
      size: RECEIVED_COLUMN_SIZES.endpoints,
      enableSorting: false,
      cell: ({ row }): ReactElement => <CutText value={row.original.endpoints.map((endpoint) => assetNameText(endpoint, unnamed)).join(', ')} />,
    },
  ];

  return (
    <SectionCard title={t`Data it receives or stores`} titleVariant="inside">
      <TooltipHintProvider>
        <DataPageLayout
          data={received}
          columns={columns}
          storageKey="thirdPartyReceivedData"
          hidePagination
          fixedColumnWidths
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
      </TooltipHintProvider>
    </SectionCard>
  );
};

export const ThirdPartyReceivedDataTab: FunctionComponent<{ thirdParty: ThirdParty }> = ({ thirdParty }) => {
  const trpc = useTRPC();
  const { data: endpoints } = useQuery(trpc.thirdParties.getThirdPartyEndpoints.queryOptions({ thirdPartyId: thirdParty.id }));
  return <ReceivedDataCard received={receivedPrimaryAssets(endpoints ?? [])} />;
};
