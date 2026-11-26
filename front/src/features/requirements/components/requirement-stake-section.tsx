import { DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { Chip, Paper } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import type { SectionView } from '../../primary-assets/primary-asset-page-list-search';
import type { StakeRow } from '../requirement-page-utils';
import { TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTenant } from '../../../providers/tenant-provider';
import { PrimaryAssetGraphCard } from '../../asset-dependencies/components/primary-asset-graph-card';
import { dependencyGraphViews } from '../../asset-dependencies/graph-view-options';
import { ANY_RESOURCE_TYPE } from '../../asset-dependencies/primary-to-primary-links-utils';
import { weakestText } from '../../asset-dependencies/requirement-layer-labels';
import { weakestLinkSortKey } from '../../asset-dependencies/stake-table-utils';
import { PrimaryAssetSection, SectionGraphGrowth } from '../../primary-assets/components/primary-asset-section';
import { requirementHopOptions } from '../requirement-hop-options';
import { requirementTargets, upstreamWithin } from '../requirement-reach-utils';
import { stakeLinkLabel } from '../requirement-page-labels';

const weakestOf = (row: StakeRow): string => weakestText({ distance: row.hops, weakest: row.weakest });

interface StakeColumnsOptions {
  nameOf: (assetId: string) => string,
  /** The requirements a row puts at stake, for a page listing several. */
  requirementsOf?: (row: StakeRow) => string,
}

export const stakeColumns = ({ nameOf, requirementsOf }: StakeColumnsOptions): Array<ColumnDefWithOptionsHeader<StakeRow, unknown>> => [
  {
    id: 'name',
    header: t`Primary asset`,
    size: 240,
    accessorFn: (row) => nameOf(row.id),
    cell: ({ row }): ReactElement => <CutText value={nameOf(row.original.id)} className="font-medium" />,
  },
  {
    id: 'link',
    header: t({ message: 'Link', context: 'how a primary asset puts a requirement at stake' }),
    size: 150,
    accessorFn: stakeLinkLabel,
    cell: ({ row }): ReactElement => <Chip label={stakeLinkLabel(row.original)} severity={row.original.hops === 0 ? 'info' : 'neutral'} />,
  },
  {
    id: 'hops',
    header: t`Hops`,
    size: 70,
    accessorFn: (row) => row.hops,
    cell: ({ row }): ReactElement => <span className="tabular-nums">{row.original.hops}</span>,
  },
  {
    id: 'through',
    header: t`Reached through`,
    size: 200,
    accessorFn: (row) => (row.throughAssetId === null ? '' : nameOf(row.throughAssetId)),
    cell: ({ row }): ReactElement => (row.original.throughAssetId === null ? <EmptyValue /> : <CutText value={nameOf(row.original.throughAssetId)} />),
  },
  {
    id: 'weakest',
    header: t`Weakest link`,
    size: 140,
    accessorFn: (row) => weakestLinkSortKey(row.weakest),
    cell: ({ row }): ReactElement => (row.original.hops === 0 ? <EmptyValue /> : <span>{weakestOf(row.original)}</span>),
  },
  ...(requirementsOf === undefined
    ? []
    : [{
      id: 'requirements',
      header: t`Requirements at stake`,
      size: 320,
      accessorFn: requirementsOf,
      cell: ({ row }): ReactElement => <CutText value={requirementsOf(row.original)} />,
    } satisfies ColumnDefWithOptionsHeader<StakeRow, unknown>]),
];

interface StakeTableProps {
  rows: ReadonlyArray<StakeRow>,
  organizationId: string,
  nameOf: (assetId: string) => string,
  requirementsOf?: (row: StakeRow) => string,
  storageKey: string,
  emptyText: string,
}

export const StakeTable: FunctionComponent<StakeTableProps> = ({ rows, organizationId, nameOf, requirementsOf, storageKey, emptyText }) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  return (
    <Paper>
      <TooltipHintProvider>
        <DataPageLayout
          data={[...rows]}
          columns={stakeColumns({ nameOf, requirementsOf })}
          storageKey={storageKey}
          fixedColumnWidths
          onClickRow={({ original }) => {
            void navigate({
              to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId',
              params: { tenantId, organizationId, primaryAssetId: original.id },
            });
          }}
          search={{
            placeholder: t`Search primary assets...`,
            texts: (row) => [nameOf(row.id), stakeLinkLabel(row), row.throughAssetId === null ? '' : nameOf(row.throughAssetId), requirementsOf?.(row) ?? ''],
          }}
          emptyState={<p className="txt-sub-content text-default-secondary">{emptyText}</p>}
        />
      </TooltipHintProvider>
    </Paper>
  );
};

interface RequirementStakeSectionProps {
  requirementId: string,
  organizationId: string,
  chain: PrimaryAssetChain,
  rows: ReadonlyArray<StakeRow>,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
}

/** Every primary asset whose outage puts the requirement at stake: its targets and what they depend on. */
export const RequirementStakeSection: FunctionComponent<RequirementStakeSectionProps> = ({ requirementId, organizationId, chain, rows, view, onViewChange }) => {
  const [hiddenStrengths, setHiddenStrengths] = useState<Array<PrimaryToPrimaryLinkStrength>>([]);
  const [resourceType, setResourceType] = useState(ANY_RESOURCE_TYPE);
  const [hops, setHops] = useState<FocusHops>('all');
  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const nameOf = (assetId: string): string => names.get(assetId) ?? '';
  const emptyText = t`No primary asset of the risk scope puts it at stake.`;
  const targetIds = requirementTargets(chain.model, requirementId).map((link) => link.target);
  // The requirement's targets are its first link, so the assets they depend on are the second.
  const keptIds = upstreamWithin(chain.links, targetIds, hops === 'all' ? DEPENDENCY_GRAPH_MAX_DEPTH : hops - 1);

  return (
    <PrimaryAssetSection title={t`Primary assets that put it at stake`} view={view} onViewChange={onViewChange}>
      {view === 'list' && <StakeTable rows={rows} organizationId={organizationId} nameOf={nameOf} storageKey="requirement-page-stake" emptyText={emptyText} />}
      {view === 'graph' && rows.length === 0 && (
        <Paper><p className="text-default-secondary">{emptyText}</p></Paper>
      )}
      {view === 'graph' && rows.length > 0 && (
        <SectionGraphGrowth>
          {(growth) => (
            <PrimaryAssetGraphCard
              instanceKey="requirement-page:stake"
              organizationId={organizationId}
              extraHeight={growth}
              assets={chain.assets}
              keptIds={keptIds}
              hiddenStrengths={hiddenStrengths}
              onHiddenStrengthsChange={setHiddenStrengths}
              resourceType={resourceType}
              onResourceTypeChange={setResourceType}
              requirementsLayer
              onRequirementsLayerChange={() => undefined}
              hiddenCriteria={[]}
              onHiddenCriteriaChange={() => undefined}
              views={dependencyGraphViews('columns', () => undefined, { views: ['columns'] })}
              focusRequirementId={requirementId}
              focusHops={{ value: hops, onChange: setHops, options: requirementHopOptions() }}
              focusOn={[requirementId]}
              keepsViewInAddress={false}
              onClearFilters={() => {
                setHiddenStrengths([]);
                setResourceType(ANY_RESOURCE_TYPE);
                setHops('all');
              }}
            />
          )}
        </SectionGraphGrowth>
      )}
    </PrimaryAssetSection>
  );
};
