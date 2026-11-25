import { Button, Icon, Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { DEPENDENCY_GRAPH_DEFAULT_DEPTH, PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import type { GraphDirection } from '../dependency-graph-utils';
import type { DependencyGraphView } from '../graph-view-options';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { GraphViewSwitcher } from '../../../components/shared/graph-view-switcher';
import { DEPENDENCY_GRAPH_VIEWS, dependencyGraphViewOptions } from '../graph-view-options';
import { usePersistedView, useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { anchorColumns, anchorLinkRoles, buildDependencyGraph, keepDirection, keepRole, keepStrengths, primaryLinkStrengthCounts } from '../dependency-graph-utils';
import { GapIcon } from '../../../components/ui/gap-icon';
import { ANY_LINK_ROLE, linkRolesPresent } from '../link-roles-utils';
import { primaryAssetDependenciesListSearchSchema } from '../primary-asset-dependencies-list-search';
import { resolveOptionFilter } from '../../../utils';
import { useBlastThreshold } from '../blast-radius-threshold';
import { PRIMARY_ASSET_DEPENDENCY_LAYOUT } from '../hooks/use-asset-pages';
import { useGraphArrangement } from '../use-graph-arrangement';
import { LinkRoleFilter } from './link-role-filter';
import { BlastRadiusCard } from './blast-radius-card';
import { DependencyGraphCard, DependencyGraphDepthSelect, DependencyGraphDirectionSelect } from './dependency-graph-card';
import { DownstreamImpactCard } from './downstream-impact-card';
import { StrengthChip } from './primary-asset-graph-card';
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
  const { view, setView } = usePersistedView<'graph' | 'list'>('primary-asset-dependencies', 'graph', ['graph', 'list']);
  const { view: persistedLayout, setView: persistLayout } = usePersistedView<DependencyGraphView>(PRIMARY_ASSET_DEPENDENCY_LAYOUT, 'columns', [...DEPENDENCY_GRAPH_VIEWS]);
  const [depth, setDepth] = useState(DEPENDENCY_GRAPH_DEFAULT_DEPTH);
  const arrangement = useGraphArrangement('dependencies', primaryAssetId);
  const [direction, setDirection] = useState<GraphDirection>('both');
  const { filters, setFilters } = useUrlListFilters(primaryAssetDependenciesListSearchSchema);
  const { setShown: setThreshold } = useBlastThreshold();
  // An address naming failing assets opens their blast radius, so a shared link shows the scenario.
  const layout: DependencyGraphView = filters.failing.length > 0 ? 'blast' : persistedLayout;
  const drawsChain = layout !== 'blast';
  const setLayout = (next: DependencyGraphView): void => {
    persistLayout(next);
    if (next !== 'blast' && filters.failing.length > 0) {
      setFilters({ failing: [] });
    }
  };
  const [manageOpen, setManageOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(new Set());

  // The list below runs its own query, and these cost a walk per level.
  const { data, isError } = useQuery(trpc.assetDependencies.getPrimaryAssetDependencyGraph.queryOptions(
    { primaryAssetId, depth },
    { enabled: view === 'graph' && drawsChain },
  ));
  const { data: primaryLinkGraph, isError: isPrimaryLinkGraphError } = useQuery(trpc.assetDependencies.getPrimaryToPrimaryLinkGraph.queryOptions(
    { primaryAssetId, depth },
    { enabled: view === 'graph' && drawsChain },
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
    [primaryAssetId, role, expandedGroups],
  );
  const linksOtherPrimaryAssets = (primaryLinkGraph?.primaryAssets.length ?? 0) > 0;

  const viewItems: Array<IconButtonGroupItem<'graph' | 'list'>> = [
    { value: 'graph', icon: <Icon name="network" size={16} />, tooltip: t`Graph view` },
    { value: 'list', icon: <Icon name="list" size={16} />, tooltip: t`List view` },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <IconButtonGroup items={viewItems} value={view} onChange={setView} />
        {view === 'graph' && <GraphViewSwitcher options={dependencyGraphViewOptions()} value={layout} onChange={setLayout} ariaLabel={t`Graph view`} />}
        {view === 'graph' && drawsChain && (
          <>
            <DependencyGraphDirectionSelect direction={direction} onDirectionChange={setDirection} />
            {(roleOptions?.length ?? 0) > 0 && (
              <LinkRoleFilter roles={roleOptions ?? []} role={role} onChange={(next) => setFilters({ role: next })} />
            )}
            <DependencyGraphDepthSelect depth={depth} onDepthChange={setDepth} />
            {expandedGroups.size > 0 && (
              <Button priority="secondary" onClick={() => setExpandedGroups(new Set())}>
                <Trans>Group the assets again</Trans>
              </Button>
            )}
          </>
        )}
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
          centreId={primaryAssetId}
          organizationId={organizationId}
          extraSourceIds={filters.failing}
          onExtraSourceIdsChange={(failing) => setFilters({ failing })}
        />
      )}
      {view === 'graph' && drawsChain && (isError || isPrimaryLinkGraphError) && (
        <Paper className="flex flex-col items-center gap-4 p-[48px_24px]">
          <GapIcon name="server-off" size={24} className="text-muted-foreground" />
          <div className="text-center">
            <Text as="p" variant="title-sm" className="font-medium">
              <Trans>Failed to load the dependency graph</Trans>
            </Text>
            <Text variant="content-compact" className="text-muted-foreground">
              <Trans>An error occurred while computing the dependency chain. Please try again.</Trans>
            </Text>
          </div>
        </Paper>
      )}
      {view === 'graph' && drawsChain && hasPrimaryLinks && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="txt-sub-content text-default-secondary">{t({ message: 'Strength', context: 'of a dependency' })}</span>
          <div role="group" aria-label={t`Show the dependencies of each strength`} className="flex flex-wrap items-center gap-2">
            {PRIMARY_TO_PRIMARY_LINK_STRENGTHS.map((strength) => (
              <StrengthChip
                key={strength}
                strength={strength}
                count={strengthCounts[strength]}
                shown={!hiddenStrengths.includes(strength)}
                onToggle={() => toggleStrength(strength)}
              />
            ))}
          </div>
        </div>
      )}
      {view === 'graph' && drawsChain && !isError && !isPrimaryLinkGraphError && (
        <DependencyGraphCard
          layout={layout === 'layered' ? 'layered' : 'free'}
          grouping={grouping}
          model={model}
          kept={kept}
          depth={depth}
          onDepthChange={setDepth}
          currentAssetId={primaryAssetId}
          arrangement={arrangement}
          marksCurrentAsset={linksOtherPrimaryAssets}
          declaresDependencies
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
