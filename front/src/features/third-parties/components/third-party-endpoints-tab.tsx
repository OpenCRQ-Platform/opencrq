import { Button, Icon, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ThirdPartyPostQuantum } from './third-party-post-quantum';
import type { ThirdParty, ThirdPartyEndpoint as Endpoint } from './third-party-types';
import { AssetName } from '../../../components/shared/asset-name';
import { CutText, SectionCard, TooltipHintProvider } from '../../../components/shared';
import { BadgeGroup } from '../../../components/ui/badge-group';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate, getAssetCategoryLabel } from '../../../utils';
import { getLinkRoleLabel } from '../../asset-dependencies/link-role-labels';
import { getConnectorIconBySource, getConnectorNameBySource } from '../../integrations/components/connectors-list';
import { endpointSourceLinks } from '../endpoint-source-utils';
import { ThirdPartyEndpointsDrawer } from './third-party-endpoints-drawer';
import { EndpointMisconfigurationsCell, EndpointVerdictCell } from './third-party-post-quantum';

const OPENAEV = 'openaev';

/** Opens the origin object in a new tab, never the row it sits in. */
const SourceLink: FunctionComponent<{ href: string, children: ReactNode }> = ({ href, children }) => {
  const icon = getConnectorIconBySource(OPENAEV);
  const name = getConnectorNameBySource(OPENAEV) ?? OPENAEV;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 text-filigran-brand-primary hover:underline focus-visible:underline"
      onClick={(event) => event.stopPropagation()}
    >
      {icon !== null && <img src={icon} alt={name} title={name} className="h-4 w-4 shrink-0 rounded-full object-contain" />}
      <Text as="span" variant="content-compact">{children}</Text>
      <Icon name="external-link" size={16} />
    </a>
  );
};

const EndpointSourceCell: FunctionComponent<{ openaevUrl: string | null, endpoint: ThirdPartyPostQuantum['endpoints'][number] | undefined }> = ({ openaevUrl, endpoint }) => {
  const { asset, test } = endpointSourceLinks(openaevUrl, endpoint);
  if (asset === null && test === null) {
    return <EmptyValue />;
  }
  const testedOn = test === null ? null : formatDate(test.checkedAt);
  return (
    <div className="flex flex-col items-start gap-1.5">
      {asset !== null && <SourceLink href={asset}><Trans context="OpenAEV source link">Asset</Trans></SourceLink>}
      {test !== null && <SourceLink href={test.href}><Trans>Test of {testedOn}</Trans></SourceLink>}
    </div>
  );
};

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
 * The verdict column is sized to its whole header ("Post-quantum TLS check"): the DataTable header
 * label wrapper does not shrink, so a header wider than its column is clipped, not cut with an ellipsis.
 * The misconfigurations and data headers therefore draw a short label that fits its column at 1080 in
 * every locale, the full wording in the header tooltip.
 */
const ENDPOINT_COLUMN_SIZES = { name: 116, category: 90, verdict: 180, misconfigurations: 168, data: 148, source: 94 } as const;

/** The data an endpoint carries on two lines at most: the names cut on one line, the roles as one badge group. */
const EndpointDataCell: FunctionComponent<{ dataLinks: Endpoint['dataLinks'] }> = ({ dataLinks }) => {
  if (dataLinks.length === 0) {
    return <EmptyValue />;
  }
  const names = dataLinks.map((link) => link.primaryAssetName).join(', ');
  const roles = [...new Set(dataLinks.flatMap((link) => link.roles))];
  const detail = dataLinks.map((link) => `${link.primaryAssetName}: ${link.roles.map(getLinkRoleLabel).join(', ')}`).join('; ');
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <CutText value={detail}>{names}</CutText>
      {roles.length > 0 && <BadgeGroup items={roles.map((role) => ({ title: getLinkRoleLabel(role) }))} chipClassName="max-w-[110px]" />}
    </div>
  );
};

const EndpointsCard: FunctionComponent<EndpointsCardProps> = ({ endpoints, hiddenCount, isLoading, postQuantum, openaevUrl, onManage }) => {
  const navigate = useNavigate();
  const count = endpoints?.length ?? 0;
  const postQuantumById = new Map((postQuantum?.endpoints ?? []).map((endpoint) => [endpoint.id, endpoint]));
  const columns: Array<ColumnDefWithOptionsHeader<Endpoint, unknown>> = [
    {
      id: 'name',
      header: t`Endpoint`,
      size: ENDPOINT_COLUMN_SIZES.name,
      accessorFn: (row) => row.name ?? row.derivedName ?? '',
      cell: ({ row }): ReactElement => <AssetName name={row.original.name} derivedName={row.original.derivedName} className="font-medium" />,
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
      header: () => <CutText value={t`Post-quantum TLS check`} />,
      size: ENDPOINT_COLUMN_SIZES.verdict,
      enableSorting: false,
      cell: ({ row }): ReactElement => <EndpointVerdictCell endpoint={postQuantumById.get(row.original.id)} />,
    },
    {
      id: 'misconfigurations',
      header: () => <CutText value={t`Open misconfigurations`}>{t({ message: 'Open misconfigurations', context: 'short column header' })}</CutText>,
      size: ENDPOINT_COLUMN_SIZES.misconfigurations,
      enableSorting: false,
      cell: ({ row }): ReactElement => <EndpointMisconfigurationsCell endpoint={postQuantumById.get(row.original.id)} />,
    },
    {
      id: 'data',
      header: () => <CutText value={t`Data it transmits or stores`}>{t({ message: 'Data it carries', context: 'short column header' })}</CutText>,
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
      cell: ({ row }): ReactElement => <EndpointSourceCell openaevUrl={openaevUrl} endpoint={postQuantumById.get(row.original.id)} />,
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
