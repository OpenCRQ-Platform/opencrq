import { Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import type { InterestedPartyRow, PageRequirementRow } from '../primary-asset-page-utils';
import type { SectionView } from '../primary-asset-page-list-search';
import { TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { assetNodeId, buildInterestedPartiesGraph } from '../../requirements/requirements-graph-utils';
import { formatList } from '../../../utils/format-list';
import { interestedPartyRows } from '../primary-asset-page-utils';
import { ChainGraphCard } from './chain-graph-card';
import { PrimaryAssetSection } from './primary-asset-section';

interface PrimaryAssetPartiesSectionProps {
  primaryAssetId: string,
  organizationId: string,
  chain: PrimaryAssetChain,
  rows: ReadonlyArray<PageRequirementRow>,
  hitPaths: ReadonlyMap<string, ReadonlyArray<string>>,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
}

/** Who an outage of the asset concerns: the parties owed a requirement at stake. */
export const PrimaryAssetPartiesSection: FunctionComponent<PrimaryAssetPartiesSectionProps> = ({
  primaryAssetId,
  organizationId,
  chain,
  rows,
  hitPaths,
  view,
  onViewChange,
}) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const { data: requirements } = useQuery(trpc.requirements.getRequirements.queryOptions({ organizationId }, { enabled: view === 'graph' }));
  const parties = interestedPartyRows(rows);
  const graphModel = requirements === undefined
    ? null
    : buildInterestedPartiesGraph(
      primaryAssetId,
      rows.map((row) => ({ requirementId: row.id, coveredAssetId: row.throughAssetId ?? primaryAssetId })),
      requirements,
      chain.assets.map((asset) => ({ ...asset, businessValueCategories: [...asset.businessValueCategories] })),
      hitPaths,
      new Map([...chain.brokenBy].map(([id, scenarios]) => [id, [...scenarios]])),
    );
  const requirementsText = (row: InterestedPartyRow): string => formatList(row.requirementNames);

  const columns: Array<ColumnDefWithOptionsHeader<InterestedPartyRow, unknown>> = [
    {
      id: 'name',
      header: t`Interested party`,
      size: 260,
      accessorFn: (row) => row.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.name} className="font-medium" />,
    },
    {
      id: 'hops',
      header: t`Hops`,
      size: 80,
      accessorFn: (row) => row.hops,
      cell: ({ row }): ReactElement => <span className="tabular-nums">{row.original.hops}</span>,
    },
    {
      id: 'requirementCount',
      header: t`Requirements at stake`,
      size: 170,
      accessorFn: (row) => row.requirementIds.length,
      cell: ({ row }): ReactElement => <span className="tabular-nums">{row.original.requirementIds.length}</span>,
    },
    {
      id: 'requirements',
      header: t`Through the requirements`,
      size: 420,
      accessorFn: requirementsText,
      cell: ({ row }): ReactElement => <CutText value={requirementsText(row.original)} />,
    },
  ];

  return (
    <PrimaryAssetSection title={t`Interested parties`} view={view} onViewChange={onViewChange}>
      {view === 'list' && (
        <Paper>
          <TooltipHintProvider>
            <DataPageLayout
              data={parties}
              columns={columns}
              storageKey="primary-asset-interested-parties"
              fixedColumnWidths
              onClickRow={({ original }) => {
                void navigate({
                  to: '/$tenantId/{-$organizationId}/interested-parties/$interestedPartyId',
                  params: { tenantId, organizationId, interestedPartyId: original.id },
                });
              }}
              search={{ placeholder: t`Search interested parties...`, texts: (row) => [row.name, requirementsText(row)] }}
              emptyState={(
                <Text variant="content-compact" className="text-default-secondary">
                  <Trans>No requirement at stake is owed to an interested party.</Trans>
                </Text>
              )}
            />
          </TooltipHintProvider>
        </Paper>
      )}
      {view === 'graph' && (
        <ChainGraphCard
          instanceKey="primary-asset-page:parties"
          markedNodeId={assetNodeId(primaryAssetId)}
          organizationId={organizationId}
          model={graphModel}
          arrowsLegend={t`The arrows follow an outage of this asset, through the assets depending on it, to the requirements and the parties they are owed to.`}
          emptyState={<p className="text-default-secondary"><Trans>No requirement at stake is owed to an interested party.</Trans></p>}
        />
      )}
    </PrimaryAssetSection>
  );
};
