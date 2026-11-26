import { Button, Icon, Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { DEPENDENCY_GRAPH_MAX_DEPTH, PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { List } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import type { GraphDirection } from '../dependency-graph-utils';
import type { DependencyGraphView } from '../graph-view-options';
import { hopsDepth, hopsFromDepth } from '../../../components/shared/column-graph-focus-hops-utils';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { DEPENDENCY_GRAPH_VIEWS, dependencyGraphViews } from '../graph-view-options';
import { usePersistedView, useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { useOptionalTenant } from '../../../providers/tenant-provider';
import { anchorColumns, anchorLinkRoles, buildDependencyGraph, keepDirection, keepRole, keepStrengths, primaryLinkStrengthCounts } from '../dependency-graph-utils';
import { GapIcon } from '../../../components/ui/gap-icon';
import { ANY_LINK_ROLE, linkRolesPresent } from '../link-roles-utils';
import { PRIMARY_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS, primaryAssetDependenciesListSearchSchema } from '../primary-asset-dependencies-list-search';
import { resolveOptionFilter } from '../../../utils';
import { scenariosLayerFilter } from '../../risk-scenarios/graph/scenario-layer-filter';
import { SCENARIO_INK_PROPERTY } from '../../risk-scenarios/graph/scenario-graph-paint';
import { useScopeScenarios } from '../../risk-scenarios/graph/use-scope-scenarios';
import { useBlastThreshold } from '../blast-radius-threshold';
import { PRIMARY_ASSET_DEPENDENCY_LAYOUT } from '../hooks/use-asset-pages';
import { scenarioFailing } from '../blast-scenario-utils';
import { useBlastScenario } from '../use-blast-scenario';
import { useGraphArrangement } from '../use-graph-arrangement';
import { BlastRadiusCard } from './blast-radius-card';
import { DependencyGraphCard } from './dependency-graph-card';
import { DownstreamImpactCard } from './downstream-impact-card';
import { directionFilter, roleFilter, strengthFilter, strengthTitle } from './graph-filter-sections';
import { ManagePrimaryAssetDependenciesDrawer } from './manage-dependencies-drawer';
import { PrimaryToPrimaryLinksCard } from './primary-to-primary-links-card';
import { SupportToPrimaryLinksCard } from './support-to-primary-links-card';

interface PrimaryAssetDependenciesTabProps {
  primaryAssetId: string,
  primaryAssetName: string,
  organizationId: string,
}

export const PrimaryAssetDependenciesTab: FunctionComponent<PrimaryAssetDependenciesTabProps> = ({
  primaryAssetId,
  primaryAssetName,
  organizationId,
}) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const tenantId = useOptionalTenant()?.tenantId ?? '';
  const { view, setView } = usePersistedView<'graph' | 'list'>('primary-asset-dependencies', 'graph', ['graph', 'list']);
  const { view: persistedLayout, setView: persistLayout } = usePersistedView<DependencyGraphView>(PRIMARY_ASSET_DEPENDENCY_LAYOUT, 'columns', [...DEPENDENCY_GRAPH_VIEWS]);
  const arrangement = useGraphArrangement('dependencies', primaryAssetId);
  const { filters, setFilters } = useUrlListFilters(primaryAssetDependenciesListSearchSchema);
  const { direction, hops } = filters;
  const depth = hopsDepth(hops, DEPENDENCY_GRAPH_MAX_DEPTH);
  const setDirection = (next: GraphDirection): void => setFilters({ direction: next });
  const setHops = (next: FocusHops): void => setFilters({ hops: next });
  const setDepth = (next: number): void => setHops(hopsFromDepth(next));
  const { setShown: setThreshold, resetShown: resetThreshold } = useBlastThreshold();
  // An address naming failing assets opens their blast radius, so a shared link shows the scenario.
  const setFailing = (failing: Array<string>, reach?: FocusHops): void => setFilters(reach === undefined ? { failing } : { failing, reach });
  const scenario = useBlastScenario({ remembered: persistedLayout, rememberView: persistLayout, failing: filters.failing, setFailing });
  const { layout } = scenario;
  const drawsChain = layout !== 'blast';
  const [manageOpen, setManageOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(new Set());
  const [scenariosLayer, setScenariosLayer] = useState(false);
  const { data: scopeScenarios } = useScopeScenarios(organizationId, scenariosLayer && view === 'graph' && drawsChain);

  // The list below runs its own query, and these cost a walk per level.
  const { data, isError, isPlaceholderData, refetch } = useQuery(trpc.assetDependencies.getPrimaryAssetDependencyGraph.queryOptions(
    { primaryAssetId, depth },
    { enabled: view === 'graph' && drawsChain, placeholderData: keepPreviousData },
  ));
  const { data: primaryLinkGraph, isError: isPrimaryLinkGraphError, isPlaceholderData: isPrimaryLinkGraphPlaceholder, refetch: refetchPrimaryLinkGraph } = useQuery(trpc.assetDependencies.getPrimaryToPrimaryLinkGraph.queryOptions(
    { primaryAssetId, depth },
    { enabled: view === 'graph' && drawsChain, placeholderData: keepPreviousData },
  ));

  const unnamedAsset = t`Unnamed asset`;
  const internet = t`Internet`;
  /** Kept stable because the graph hands it to a simulation that owns the node objects it holds. */
  // eslint-disable-next-line no-restricted-syntax -- see above: the model's identity is the simulation's state.
  const built = useMemo(
    () => (data && primaryLinkGraph
      ? buildDependencyGraph([{ id: primaryAssetId, name: primaryAssetName }], data, { unnamedAsset, internet }, 'dependencies', primaryLinkGraph)
      : null),
    [data, primaryLinkGraph, primaryAssetId, primaryAssetName, unnamedAsset, internet],
  );
  const roleOptions = built === null ? undefined : linkRolesPresent(anchorLinkRoles(built, primaryAssetId));
  const role = resolveOptionFilter(filters.role, roleOptions, ANY_LINK_ROLE);
  const roleSection = (roleOptions?.length ?? 0) > 0 ? [roleFilter(roleOptions ?? [], role, (next) => setFilters({ role: next }))] : [];
  const { hiddenStrengths } = filters;
  // eslint-disable-next-line no-restricted-syntax -- the graph card needs the model's identity kept across renders.
  const model = useMemo(
    () => {
      if (built === null) {
        return null;
      }
      const byRole = role === ANY_LINK_ROLE ? built : keepRole(built, primaryAssetId, role);
      return anchorColumns(keepDirection(byRole, primaryAssetId, direction, depth), primaryAssetId, direction);
    },
    [built, primaryAssetId, role, direction, depth],
  );
  const kept = model === null ? null : keepStrengths(model, primaryAssetId, new Set(hiddenStrengths));
  const strengthCounts = built === null ? null : primaryLinkStrengthCounts(built);
  const hasPrimaryLinks = strengthCounts !== null && Object.values(strengthCounts).some((count) => count > 0);
  const toggleStrength = (strength: PrimaryToPrimaryLinkStrength): void => {
    const hidden = hiddenStrengths.includes(strength)
      ? hiddenStrengths.filter((candidate) => candidate !== strength)
      : PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((candidate) => candidate === strength || hiddenStrengths.includes(candidate));
    setFilters({ hiddenStrengths: hidden });
    setThreshold(PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((candidate) => !hidden.includes(candidate)));
  };
  // eslint-disable-next-line no-restricted-syntax -- a new object each render would lay the graph out again.
  const grouping = useMemo(
    () => ({ anchorId: primaryAssetId, byRole: role === ANY_LINK_ROLE, expanded: expandedGroups, onExpandedChange: setExpandedGroups }),
    [primaryAssetId, role, expandedGroups, setExpandedGroups],
  );

  const toolbar = { views: dependencyGraphViews(layout, scenario.switchView) };
  const previousViewLabel = toolbar.views.choices.find((choice) => choice.value === scenario.previousView)?.label;
  const graphFilters = {
    sections: [
      directionFilter(direction, setDirection),
      ...roleSection,
      ...(hasPrimaryLinks
        ? [strengthFilter({
          id: 'strength',
          title: strengthTitle(),
          countOf: (strength) => strengthCounts?.[strength] ?? 0,
          shown: PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((strength) => !hiddenStrengths.includes(strength)),
          onToggle: toggleStrength,
        })]
        : []),
      scenariosLayerFilter(scopeScenarios?.length ?? 0, scenariosLayer, `var(${SCENARIO_INK_PROPERTY})`, () => setScenariosLayer(!scenariosLayer)),
    ],
    onClear: () => {
      setScenariosLayer(false);
      setFilters({ direction: 'both', hops: PRIMARY_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS.hops, role: ANY_LINK_ROLE, hiddenStrengths: [] });
      resetThreshold();
    },
  };

  const viewItems: Array<IconButtonGroupItem<'graph' | 'list'>> = [
    { value: 'graph', icon: <Icon name="network" size={16} />, tooltip: t`Graph view` },
    { value: 'list', icon: <Icon name="list" size={16} />, tooltip: t`List view` },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <IconButtonGroup items={viewItems} value={view} onChange={setView} />
        <span className="flex-1" />
        <Button priority="secondary" onClick={() => setManageOpen(true)}>
          <Trans>Manage</Trans>
        </Button>
      </div>

      {view === 'list' && (
        <>
          <SupportToPrimaryLinksCard primaryAssetId={primaryAssetId} assetName={primaryAssetName} />
          <PrimaryToPrimaryLinksCard primaryAssetId={primaryAssetId} />
          <DownstreamImpactCard assetId={primaryAssetId} organizationId={organizationId} />
        </>
      )}
      {view === 'graph' && layout === 'blast' && (
        <BlastRadiusCard
          organizationId={organizationId}
          failingIds={scenarioFailing(filters.failing, primaryAssetId)}
          reach={filters.reach}
          onFailingIdsChange={setFailing}
          onLeave={scenario.leave}
          previousViewLabel={previousViewLabel}
          toolbar={toolbar}
        />
      )}
      {view === 'graph' && drawsChain && (
        <DependencyGraphCard
          isRefreshing={isPlaceholderData || isPrimaryLinkGraphPlaceholder}
          failure={isError || isPrimaryLinkGraphError
            ? {
              title: t`Failed to load the dependency graph`,
              description: t`An error occurred while computing the dependency chain. Please try again.`,
              onRetry: () => {
                void refetch();
                void refetchPrimaryLinkGraph();
              },
            }
            : undefined}
          layout={layout === 'layered' ? 'layered' : 'free'}
          grouping={grouping}
          model={model}
          kept={kept}
          depth={depth}
          onDepthChange={setDepth}
          currentAssetId={primaryAssetId}
          arrangement={arrangement}
          marksCurrentAsset
          focusHops={{ value: hops, onChange: setHops }}
          focusOn={[primaryAssetId]}
          declaresDependencies
          blastRadius={{ show: scenario.show }}
          keepsStateAs={`dependencies:${primaryAssetId}`}
          scenarioLayer={scenariosLayer
            ? {
              scenarios: scopeScenarios ?? [],
              organizationId,
              onOpen: (riskScenarioId) => {
                void navigate({ to: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', params: { tenantId, organizationId, riskScenarioId } });
              },
            }
            : undefined}
          toolbar={toolbar}
          filters={graphFilters}
          emptyState={(
            <>
              <p className="text-default-secondary">
                {direction === 'both' && <Trans>No dependency is declared for {primaryAssetName}.</Trans>}
                {direction === 'providers' && <Trans>{primaryAssetName} depends on nothing declared.</Trans>}
                {direction === 'dependents' && <Trans>Nothing declared depends on {primaryAssetName}.</Trans>}
              </p>
              <Button priority="secondary" onClick={() => setManageOpen(true)}>
                <Trans>Manage dependencies</Trans>
              </Button>
            </>
          )}
        />
      )}

      <ManagePrimaryAssetDependenciesDrawer
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        primaryAssetId={primaryAssetId}
        primaryAssetName={primaryAssetName}
      />
    </div>
  );
};
