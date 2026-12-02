import { Button, Chip, Icon, Paper, Spinner, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { AssetCategory } from '@app/module/client';
import { DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import { List } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { ColumnGraphToolbarSlots } from '../../../components/shared/column-graph-toolbar';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import type { DependencyGraphView } from '../graph-view-options';
import { hopsDepth, hopsFromDepth } from '../../../components/shared/column-graph-focus-hops-utils';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { DEPENDENCY_GRAPH_VIEWS } from '../graph-view-options';
import { usePersistedView, useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { getAssetCategoryLabel } from '../../../utils';
import { buildDependencyGraph } from '../dependency-graph-utils';
import { addGraphPayload } from '../dependency-graph-payload-utils';
import { supportingAssetDependenciesListSearchSchema } from '../supporting-asset-dependencies-list-search';
import { SUPPORTING_ASSET_DEPENDENCY_LAYOUT } from '../hooks/use-asset-pages';
import { useGraphView } from '../use-graph-view';
import { GraphHistoryContext } from '../../../components/shared/graph-history';
import { graphWrite } from '../graph-view-address-utils';
import { useGraphArrangement } from '../use-graph-arrangement';
import { usePrimaryAssetLevels } from '../hooks/use-primary-asset-levels';
import { BlastRadiusCard } from './blast-radius-card';
import { DependencyGraphCard } from './dependency-graph-card';
import { ManageSupportingAssetDependenciesDrawer } from './manage-dependencies-drawer';
import { SupportToPrimaryLinksCard } from './support-to-primary-links-card';
import { SupportToSupportLinksCard } from './support-to-support-links-card';
import { SupportingAssetImpactCards } from './supporting-asset-impact-cards';

interface SupportingAssetDependenciesTabProps {
  supportingAssetId: string,
  supportingAssetName: string,
  categoryId: AssetCategory | undefined,
}

export const SupportingAssetDependenciesTab: FunctionComponent<SupportingAssetDependenciesTabProps> = ({
  supportingAssetId,
  supportingAssetName,
  categoryId,
}) => {
  const trpc = useTRPC();
  const { view, setView } = usePersistedView<'graph' | 'list'>('supporting-asset-dependencies', 'graph', ['graph', 'list']);
  const { view: persistedLayout, setView: persistLayout } = usePersistedView<DependencyGraphView>(SUPPORTING_ASSET_DEPENDENCY_LAYOUT, 'columns', [...DEPENDENCY_GRAPH_VIEWS]);
  const { filters: urlFilters, setFilters: setUrlFilters } = useUrlListFilters(supportingAssetDependenciesListSearchSchema);
  const { hops } = urlFilters;
  const depth = hopsDepth(hops, DEPENDENCY_GRAPH_MAX_DEPTH);
  // An address naming failing assets opens their blast radius, so a shared link shows the scenario.
  const graphView = useGraphView({ pageFocus: [supportingAssetId], remembered: persistedLayout, rememberView: persistLayout });
  const { layout } = graphView;
  const drawsChain = layout !== 'blast';
  const setHops = (next: FocusHops): void => setUrlFilters({ hops: next }, graphWrite('depth'));
  const setDepth = (next: number): void => setHops(hopsFromDepth(next));
  const arrangement = useGraphArrangement('dependencies', supportingAssetId);
  const { data: directLinks } = useQuery(trpc.assetDependencies.getSupportToPrimaryLinksBySupportingAssetId.queryOptions(
    { supportingAssetId },
    { enabled: view === 'graph' && layout === 'blast' },
  ));
  const directByScope = new Map<string, Array<string>>();
  for (const link of directLinks ?? []) {
    if (link.organizationId !== null) {
      directByScope.set(link.organizationId, [...new Set([...(directByScope.get(link.organizationId) ?? []), link.primaryAssetId])]);
    }
  }
  const [blastScope] = [...directByScope].sort((first, second) => second[1].length - first[1].length);
  const [manageOpen, setManageOpen] = useState(false);

  const { data, isError, isPlaceholderData, refetch } = useQuery(trpc.assetDependencies.getSupportingAssetDependencyGraph.queryOptions(
    { supportingAssetId, depth },
    // The two tables run their own queries, and this one costs a walk per level on each side.
    { enabled: view === 'graph' && drawsChain, placeholderData: keepPreviousData },
  ));

  const { data: findings } = useQuery(trpc.findingScore.getUniqueFindingGraph.queryOptions(
    { supportingAssetIds: [supportingAssetId], organizationId: null },
    { enabled: view === 'graph' && drawsChain },
  ));

  const unnamedAsset = t`Unnamed asset`;
  const internet = t`Internet`;
  const levels = usePrimaryAssetLevels([...(data?.primaryAssets ?? []), ...(data?.primaryLinkGraph.primaryAssets ?? [])].map((asset) => asset.id));
  /** Kept stable because the graph hands it to a simulation that owns the node objects it holds. */
  // eslint-disable-next-line no-restricted-syntax -- see above: the model's identity is the simulation's state.
  const model = useMemo(
    () => addGraphPayload(data ? buildDependencyGraph(data.primaryAssets, data, { unnamedAsset, internet }, 'dependencies', data.primaryLinkGraph, levels) : null, findings),
    [data, unnamedAsset, internet, levels, findings],
  );

  const toolbar: ColumnGraphToolbarSlots = { layered: { on: layout === 'layered', onChange: (on) => graphView.switchView(on ? 'layered' : 'columns') } };

  const viewItems: Array<IconButtonGroupItem<'graph' | 'list'>> = [
    { value: 'graph', icon: <Icon name="network" size={16} />, tooltip: t`Graph view` },
    { value: 'list', icon: <Icon name="list" size={16} />, tooltip: t`List view` },
  ];

  const content = (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <IconButtonGroup items={viewItems} value={view} onChange={setView} />
        <span className="flex-1" />
        <Button priority="secondary" onClick={() => setManageOpen(true)}>
          <Trans>Manage</Trans>
        </Button>
      </div>

      {view === 'list' && (
        <div className="flex flex-col gap-6">
          {categoryId && (
            <div className="space-y-2">
              <Text variant="content-compact"><Trans>Category</Trans></Text>
              <div className="flex flex-wrap gap-2">
                <Chip label={getAssetCategoryLabel(categoryId)} />
              </div>
            </div>
          )}
          <SupportToPrimaryLinksCard supportingAssetId={supportingAssetId} assetName={supportingAssetName} />
          <SupportToSupportLinksCard assetId={supportingAssetId} />
          <SupportingAssetImpactCards supportingAssetId={supportingAssetId} />
        </div>
      )}
      {view === 'graph' && layout === 'blast' && directLinks === undefined && (
        <Paper className="flex justify-center p-10"><Spinner size="xl" /></Paper>
      )}
      {view === 'graph' && layout === 'blast' && directLinks !== undefined && blastScope === undefined && (
        <Paper className="p-10 text-center">
          <p className="text-default-secondary"><Trans>{supportingAssetName} supports no primary asset: its outage stops none.</Trans></p>
          <Button priority="secondary" onClick={graphView.leave}><Trans>Back to the graph</Trans></Button>
        </Paper>
      )}
      {view === 'graph' && layout === 'blast' && blastScope !== undefined && (
        <BlastRadiusCard
          key={blastScope[0]}
          organizationId={blastScope[0]}
          failingIds={graphView.failing}
          reach={graphView.reach}
          onFailingIdsChange={(failing) => graphView.write({ failing }, 'failing')}
          onLeave={graphView.leave}
          previousViewLabel={graphView.previousView === null ? undefined : t`Graph view`}
          supportingPageAsset={{ id: supportingAssetId, name: supportingAssetName }}
        />
      )}
      {view === 'graph' && drawsChain && (
        <DependencyGraphCard
          isRefreshing={isPlaceholderData}
          failure={isError
            ? {
              title: t`Failed to load the dependency graph`,
              description: t`An error occurred while computing the dependency chain. Please try again.`,
              onRetry: () => void refetch(),
            }
            : undefined}
          layout={layout === 'layered' ? 'layered' : 'free'}
          model={model}
          depth={depth}
          onDepthChange={setDepth}
          currentAssetId={supportingAssetId}
          arrangement={arrangement}
          marksCurrentAsset
          focusHops={{ value: hops, onChange: setHops, centres: graphView.centres, onFocusChange: graphView.onFocusChange }}
          focusOn={[supportingAssetId]}
          declaresDependencies
          blastRadius={{ show: graphView.show }}
          selected={{ value: graphView.selection, onChange: graphView.setSelection }}
          keepsStateAs={`dependencies:${supportingAssetId}`}
          toolbar={toolbar}
          emptyState={(
            <>
              <p className="text-default-secondary">
                <Trans>No dependency is declared for {supportingAssetName}.</Trans>
              </p>
              <Button priority="secondary" onClick={() => setManageOpen(true)}>
                <Trans>Manage dependencies</Trans>
              </Button>
            </>
          )}
        />
      )}

      <ManageSupportingAssetDependenciesDrawer
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        supportingAssetId={supportingAssetId}
        supportingAssetName={supportingAssetName}
      />
    </div>
  );
  return <GraphHistoryContext value={graphView.history}>{content}</GraphHistoryContext>;
};
