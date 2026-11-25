import { Button, Icon, Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { DEPENDENCY_GRAPH_DEFAULT_DEPTH } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import type { GraphDirection } from '../dependency-graph-utils';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { usePersistedView, useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { anchorColumns, anchorLinkRoles, buildDependencyGraph, keepDirection, keepRole } from '../dependency-graph-utils';
import { GapIcon } from '../../../components/ui/gap-icon';
import { ANY_LINK_ROLE, linkRolesPresent } from '../link-roles-utils';
import { primaryAssetDependenciesListSearchSchema } from '../primary-asset-dependencies-list-search';
import { resolveOptionFilter } from '../../../utils';
import { LinkRoleFilter } from './link-role-filter';
import { DependencyGraphCard, DependencyGraphDepthSelect, DependencyGraphDirectionSelect } from './dependency-graph-card';
import { DownstreamImpactCard } from './downstream-impact-card';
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
  const [depth, setDepth] = useState(DEPENDENCY_GRAPH_DEFAULT_DEPTH);
  const [direction, setDirection] = useState<GraphDirection>('both');
  const { filters, setFilters } = useUrlListFilters(primaryAssetDependenciesListSearchSchema);
  const [manageOpen, setManageOpen] = useState(false);

  // The list below runs its own query, and these cost a walk per level.
  const { data, isError } = useQuery(trpc.assetDependencies.getPrimaryAssetDependencyGraph.queryOptions(
    { primaryAssetId, depth },
    { enabled: view === 'graph' },
  ));
  const { data: primaryLinkGraph, isError: isPrimaryLinkGraphError } = useQuery(trpc.assetDependencies.getPrimaryToPrimaryLinkGraph.queryOptions(
    { primaryAssetId, depth },
    { enabled: view === 'graph' },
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
  // eslint-disable-next-line no-restricted-syntax -- the graph card needs the model's identity kept across renders.
  const model = useMemo(
    () => (built === null
      ? null
      : anchorColumns(keepDirection(role === ANY_LINK_ROLE ? built : keepRole(built, primaryAssetId, role), primaryAssetId, direction, depth), primaryAssetId, direction)),
    [built, primaryAssetId, role, direction, depth],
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
        {view === 'graph' && (
          <>
            <DependencyGraphDirectionSelect direction={direction} onDirectionChange={setDirection} />
            {(roleOptions?.length ?? 0) > 0 && (
              <LinkRoleFilter roles={roleOptions ?? []} role={role} onChange={(next) => setFilters({ role: next })} />
            )}
            <DependencyGraphDepthSelect depth={depth} onDepthChange={setDepth} />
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
      {view === 'graph' && (isError || isPrimaryLinkGraphError) && (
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
      {view === 'graph' && !isError && !isPrimaryLinkGraphError && (
        <DependencyGraphCard
          model={model}
          depth={depth}
          onDepthChange={setDepth}
          currentAssetId={primaryAssetId}
          marksCurrentAsset={linksOtherPrimaryAssets}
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
