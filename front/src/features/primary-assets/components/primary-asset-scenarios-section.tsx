import { Chip, Paper, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import type { ScenarioRow } from '../primary-asset-page-utils';
import type { SectionView } from '../primary-asset-page-list-search';
import { TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTenant } from '../../../providers/tenant-provider';
import { formatDollar } from '../../../utils/format-currency';
import { assetNodeId, buildRiskScenariosGraph } from '../../requirements/requirements-graph-utils';
import { useScopeScenarios } from '../../risk-scenarios/graph/use-scope-scenarios';
import { scenarioRows, upstreamProviders } from '../primary-asset-page-utils';
import { ChainGraphCard } from './chain-graph-card';
import { PrimaryAssetSection } from './primary-asset-section';

interface PrimaryAssetScenariosSectionProps {
  primaryAssetId: string,
  organizationId: string,
  chain: PrimaryAssetChain,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
}

/** The risk scenarios targeting the asset, or a primary asset it depends on. */
export const PrimaryAssetScenariosSection: FunctionComponent<PrimaryAssetScenariosSectionProps> = ({
  primaryAssetId,
  organizationId,
  chain,
  view,
  onViewChange,
}) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const { data: scenarios } = useScopeScenarios(organizationId, true);
  const providers = upstreamProviders(chain.links, primaryAssetId);
  const providerPaths = new Map(providers.map((hit) => [hit.assetId, hit.path]));
  const rows = scenarioRows(scenarios ?? [], primaryAssetId, providers);
  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const nameOf = (assetId: string): string => names.get(assetId) ?? '';
  const linkLabel = (row: ScenarioRow): string => (row.hops === 0
    ? t({ message: 'Direct', context: 'a risk scenario targeting the asset' })
    : t`Through links`);
  const breaksText = (row: ScenarioRow): string => plural(row.scenario.brokenRequirementIds.length, { one: '# requirement', other: '# requirements' });

  const columns: Array<ColumnDefWithOptionsHeader<ScenarioRow, unknown>> = [
    {
      id: 'name',
      header: t`Risk scenario`,
      size: 260,
      accessorFn: (row) => row.scenario.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.scenario.name} className="font-medium" />,
    },
    {
      id: 'link',
      header: t({ message: 'Link', context: 'how a risk scenario reaches the asset' }),
      size: 130,
      accessorFn: linkLabel,
      cell: ({ row }): ReactElement => <Chip label={linkLabel(row.original)} severity={row.original.hops === 0 ? 'info' : 'neutral'} />,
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
      accessorFn: (row) => (row.hops === 0 ? '' : nameOf(row.targetAssetId)),
      cell: ({ row }): ReactElement => (row.original.hops === 0 ? <EmptyValue /> : <CutText value={nameOf(row.original.targetAssetId)} />),
    },
    {
      id: 'outcome',
      header: t`Attack outcome`,
      size: 170,
      accessorFn: (row) => row.scenario.attackOutcome.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.scenario.attackOutcome.name} />,
    },
    {
      id: 'breaks',
      header: t`Breaks`,
      size: 130,
      accessorFn: (row) => row.scenario.brokenRequirementIds.length,
      cell: ({ row }): ReactElement => (row.original.scenario.brokenRequirementIds.length === 0
        ? <EmptyValue />
        : <Chip label={breaksText(row.original)} severity="critical" />),
    },
    {
      id: 'annualLoss',
      header: t`Annual loss`,
      size: 120,
      accessorFn: (row) => row.scenario.annualLoss ?? -1,
      cell: ({ row }): ReactElement => (row.original.scenario.annualLoss === null
        ? <EmptyValue />
        : <span className="tabular-nums">{formatDollar(row.original.scenario.annualLoss)}</span>),
    },
  ];

  const graphModel = scenarios === undefined
    ? null
    : buildRiskScenariosGraph(
      primaryAssetId,
      rows.map((row) => ({ scenario: row.scenario, targetAssetId: row.targetAssetId })),
      chain.assets.map((asset) => ({ ...asset, businessValueCategories: [...asset.businessValueCategories] })),
      providerPaths,
    );

  return (
    <PrimaryAssetSection title={t`Risk scenarios`} view={view} onViewChange={onViewChange}>
      {view === 'list' && (
        <Paper>
          <TooltipHintProvider>
            <DataPageLayout
              data={rows}
              columns={columns}
              storageKey="primary-asset-risk-scenarios"
              fixedColumnWidths
              isLoading={scenarios === undefined}
              onClickRow={({ original }) => {
                void navigate({
                  to: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId',
                  params: { tenantId, organizationId, riskScenarioId: original.id },
                });
              }}
              search={{
                placeholder: t`Search risk scenarios...`,
                texts: (row) => [row.scenario.name, linkLabel(row), row.hops === 0 ? '' : nameOf(row.targetAssetId), row.scenario.attackOutcome.name],
              }}
              emptyState={(
                <Text variant="content-compact" className="text-default-secondary">
                  <Trans>No risk scenario targets this asset or an asset it depends on.</Trans>
                </Text>
              )}
            />
          </TooltipHintProvider>
        </Paper>
      )}
      {view === 'graph' && (
        <ChainGraphCard
          instanceKey="primary-asset-page:scenarios"
          markedNodeId={assetNodeId(primaryAssetId)}
          organizationId={organizationId}
          model={graphModel}
          arrowsLegend={t`The arrows follow a risk scenario from the asset it targets, through the assets this one depends on, to this asset.`}
          emptyState={<p className="text-default-secondary"><Trans>No risk scenario targets this asset or an asset it depends on.</Trans></p>}
        />
      )}
    </PrimaryAssetSection>
  );
};
