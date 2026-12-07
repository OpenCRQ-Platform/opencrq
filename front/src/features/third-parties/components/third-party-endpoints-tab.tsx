import { Button, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ThirdPartyPostQuantum } from './third-party-post-quantum';
import type { ThirdParty, ThirdPartyEndpoint as Endpoint } from './third-party-types';
import { AssetName } from '../../../components/shared/asset-name';
import { CutText, SectionCard, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { getAssetCategoryLabel } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { getLinkRoleLabel } from '../../asset-dependencies/link-role-labels';
import { SourceLink } from '../../integrations/components/source-link';
import { endpointSourceLinks } from '../endpoint-source-utils';
import { ThirdPartyEndpointsDrawer } from './third-party-endpoints-drawer';
import { EndpointCheckedOnCell, EndpointMisconfigurationsCell, EndpointVerdictCell } from './third-party-post-quantum';

/** Every endpoint of the third party, the ones the reader's markings hide counted too. */
const endpointsTitle = (count: number, hidden: number): string => {
  if (hidden === 0) {
    return plural(count, { one: '# endpoint', other: '# endpoints' });
  }
  const total = count + hidden;
  return t`${plural(total, { one: '# endpoint', other: '# endpoints' })}, ${plural(hidden, { one: '# hidden by your clearance', other: '# hidden by your clearance' })}`;
};

interface EndpointsCardProps {
  endpoints: Array<Endpoint> | undefined,
  hiddenCount: number,
  isLoading: boolean,
  postQuantum: ThirdPartyPostQuantum | undefined,
  openaevUrl: string | null,
  onManage: () => void,
}

/**
 * The column widths of a third party's Endpoints card. The table is laid out fixed
 * (`DataPageLayout` `fixedColumnWidths`) and these widths add up to the card at a 1080 px screen
 * (796 px), so it never scrolls sideways (Design standards s.3); wider screens share the room out.
 * The DataTable header label wrapper does not shrink, so a header wider than its column is clipped,
 * not cut with an ellipsis: the verdict, misconfigurations and data headers draw a short label that
 * fits its column in every locale, the full wording in the header tooltip.
 */
const ENDPOINT_COLUMN_SIZES = { name: 112, category: 94, verdict: 112, checkedOn: 120, misconfigurations: 142, data: 104, source: 112 } as const;

/** The primary assets an endpoint carries, on one line; each with the roles it plays in the tooltip. */
const EndpointDataCell: FunctionComponent<{ dataLinks: Endpoint['dataLinks'] }> = ({ dataLinks }) => {
  if (dataLinks.length === 0) {
    return <EmptyValue />;
  }
  const names = dataLinks.map((link) => link.primaryAssetName).join(', ');
  const detail = dataLinks.map((link) => `${link.primaryAssetName}: ${link.roles.map(getLinkRoleLabel).join(', ')}`).join('; ');
  return <CutText value={detail}>{names}</CutText>;
};

const EndpointsCard: FunctionComponent<EndpointsCardProps> = ({ endpoints, hiddenCount, isLoading, postQuantum, openaevUrl, onManage }) => {
  const navigate = useNavigate();
  const count = endpoints?.length ?? 0;
  const unnamed = t`Unnamed asset`;
  const postQuantumById = new Map((postQuantum?.endpoints ?? []).map((endpoint) => [endpoint.id, endpoint]));
  const columns: Array<ColumnDefWithOptionsHeader<Endpoint, unknown>> = [
    {
      id: 'name',
      header: t`Endpoint`,
      size: ENDPOINT_COLUMN_SIZES.name,
      accessorFn: (row) => row.name ?? row.derivedName ?? '',
      cell: ({ row }): ReactElement => (
        <CutText value={assetNameText(row.original, unnamed)} className="font-medium">
          <AssetName name={row.original.name} derivedName={row.original.derivedName} />
        </CutText>
      ),
    },
    {
      id: 'category',
      header: t`Category`,
      size: ENDPOINT_COLUMN_SIZES.category,
      accessorFn: (row) => getAssetCategoryLabel(row.categoryId),
      cell: ({ row }): ReactElement => <CutText value={getAssetCategoryLabel(row.original.categoryId)} />,
    },
    {
      id: 'postQuantumVerdict',
      header: () => <CutText value={t`Post-quantum TLS check`}>{t({ message: 'TLS check', context: 'short column header' })}</CutText>,
      size: ENDPOINT_COLUMN_SIZES.verdict,
      enableSorting: false,
      cell: ({ row }): ReactElement => <EndpointVerdictCell endpoint={postQuantumById.get(row.original.id)} />,
    },
    {
      id: 'checkedOn',
      header: t`Checked on`,
      size: ENDPOINT_COLUMN_SIZES.checkedOn,
      enableSorting: false,
      cell: ({ row }): ReactElement => {
        const endpoint = postQuantumById.get(row.original.id);
        return <EndpointCheckedOnCell endpoint={endpoint} testHref={endpointSourceLinks(openaevUrl, endpoint).test?.href ?? null} />;
      },
    },
    {
      id: 'misconfigurations',
      header: () => <CutText value={t`Open misconfigurations`}>{t({ message: 'Misconfigurations', context: 'short column header' })}</CutText>,
      size: ENDPOINT_COLUMN_SIZES.misconfigurations,
      enableSorting: false,
      cell: ({ row }): ReactElement => <EndpointMisconfigurationsCell endpoint={postQuantumById.get(row.original.id)} />,
    },
    {
      id: 'data',
      header: () => <CutText value={t`Data it transmits or stores`}>{t({ message: 'Data', context: 'short column header' })}</CutText>,
      size: ENDPOINT_COLUMN_SIZES.data,
      enableSorting: false,
      accessorFn: (row) => row.dataLinks.map((link) => link.primaryAssetName).join(', '),
      cell: ({ row }): ReactElement => <EndpointDataCell dataLinks={row.original.dataLinks} />,
    },
    {
      id: 'source',
      header: t`Source`,
      size: ENDPOINT_COLUMN_SIZES.source,
      enableSorting: false,
      cell: ({ row }): ReactElement => (
        <SourceLink
          source="openaev"
          href={endpointSourceLinks(openaevUrl, postQuantumById.get(row.original.id)).asset}
          label={t({ message: 'Asset', context: 'OpenAEV source link' })}
        />
      ),
    },
  ];

  return (
    <SectionCard
      title={endpointsTitle(count, hiddenCount)}
      titleVariant="inside"
      headerAction={<Button priority="secondary" size="sm" onClick={onManage}><Trans>Manage endpoints</Trans></Button>}
    >
      <TooltipHintProvider>
        <DataPageLayout
          data={endpoints ?? []}
          columns={columns}
          isLoading={isLoading}
          storageKey="thirdPartyEndpoints"
          hidePagination
          fixedColumnWidths
          onClickRow={(row) => {
            void navigate({
              to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId',
              params: (prev) => ({ tenantId: prev.tenantId ?? '', organizationId: prev.organizationId, supportingAssetId: row.original.id }),
            });
          }}
          emptyState={(
            <Text variant="content-base" className="text-default-secondary">
              {hiddenCount > 0
                ? <Trans>Your clearance hides every endpoint of this third party. Choose more among the assets synchronised from OpenAEV.</Trans>
                : <Trans>No endpoint yet. Choose the third party's endpoints among the assets synchronised from OpenAEV.</Trans>}
            </Text>
          )}
        />
      </TooltipHintProvider>
    </SectionCard>
  );
};

export const ThirdPartyEndpointsTab: FunctionComponent<{ thirdParty: ThirdParty }> = ({ thirdParty }) => {
  const trpc = useTRPC();
  const [isEndpointsOpen, setEndpointsOpen] = useState(false);
  const { data: endpoints, isLoading } = useQuery(trpc.thirdParties.getThirdPartyEndpoints.queryOptions({ thirdPartyId: thirdParty.id }));
  const { data: postQuantum } = useQuery(trpc.crqIndicators.getThirdPartyPostQuantum.queryOptions({ thirdPartyId: thirdParty.id }));
  const { data: connectorsStatus } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());

  return (
    <>
      <EndpointsCard
        endpoints={endpoints}
        hiddenCount={thirdParty.hiddenEndpointCount}
        isLoading={isLoading}
        postQuantum={postQuantum ?? undefined}
        openaevUrl={connectorsStatus?.openaev.url ?? null}
        onManage={() => setEndpointsOpen(true)}
      />
      <ThirdPartyEndpointsDrawer
        open={isEndpointsOpen}
        onClose={() => setEndpointsOpen(false)}
        thirdPartyId={thirdParty.id}
        endpoints={endpoints ?? []}
        hiddenCount={thirdParty.hiddenEndpointCount}
      />
    </>
  );
};
