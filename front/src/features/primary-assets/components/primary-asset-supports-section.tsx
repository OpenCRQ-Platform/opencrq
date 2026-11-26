import { DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import { Button } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useMemo } from 'react';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { SectionView } from '../primary-asset-page-list-search';
import { hopsFromDepth } from '../../../components/shared/column-graph-focus-hops-utils';
import { useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { resolveOptionFilter } from '../../../utils';
import { DependencyGraphCard } from '../../asset-dependencies/components/dependency-graph-card';
import { roleFilter } from '../../asset-dependencies/components/graph-filter-sections';
import { SupportToPrimaryLinksCard } from '../../asset-dependencies/components/support-to-primary-links-card';
import { anchorColumns, anchorLinkRoles, buildDependencyGraph, keepRole } from '../../asset-dependencies/dependency-graph-utils';
import { dependencyGraphViews } from '../../asset-dependencies/graph-view-options';
import { ANY_LINK_ROLE, linkRolesPresent } from '../../asset-dependencies/link-roles-utils';
import { useGraphArrangement } from '../../asset-dependencies/use-graph-arrangement';
import { PRIMARY_ASSET_PAGE_LIST_SEARCH_DEFAULTS, primaryAssetPageListSearchSchema } from '../primary-asset-page-list-search';
import { PrimaryAssetSection, SectionGraphGrowth } from './primary-asset-section';

interface PrimaryAssetSupportsSectionProps {
  primaryAssetId: string,
  primaryAssetName: string,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
  onLink: () => void,
  onShowBlastRadius: (assetIds: Array<string>, reach: FocusHops) => void,
}

/** The supporting assets the asset rests on: no other primary asset is drawn. */
export const PrimaryAssetSupportsSection: FunctionComponent<PrimaryAssetSupportsSectionProps> = ({
  primaryAssetId,
  primaryAssetName,
  view,
  onViewChange,
  onLink,
  onShowBlastRadius,
}) => {
  const trpc = useTRPC();
  const arrangement = useGraphArrangement('dependencies', primaryAssetId);
  const { filters, setFilters } = useUrlListFilters(primaryAssetPageListSearchSchema);
  const { hops } = filters;
  const setHops = (next: FocusHops): void => setFilters({ hops: next });

  const { data, isError, isPlaceholderData, refetch } = useQuery(trpc.assetDependencies.getPrimaryAssetDependencyGraph.queryOptions(
    // The whole chain whatever the depth drawn, so a node expanded beyond the depth finds its neighbours in it.
    { primaryAssetId, depth: DEPENDENCY_GRAPH_MAX_DEPTH },
    { enabled: view === 'graph', placeholderData: keepPreviousData },
  ));

  const unnamedAsset = t`Unnamed asset`;
  const internet = t`Internet`;
  /** Kept stable because the graph hands it to a simulation that owns the node objects it holds. */
  // eslint-disable-next-line no-restricted-syntax -- see above: the model's identity is the simulation's state.
  const built = useMemo(
    () => (data ? buildDependencyGraph([{ id: primaryAssetId, name: primaryAssetName }], data, { unnamedAsset, internet }, 'dependencies') : null),
    [data, primaryAssetId, primaryAssetName, unnamedAsset, internet],
  );
  const roleOptions = built === null ? undefined : linkRolesPresent(anchorLinkRoles(built, primaryAssetId));
  const role = resolveOptionFilter(filters.role, roleOptions, ANY_LINK_ROLE);
  const roleSections = (roleOptions?.length ?? 0) > 0 ? [roleFilter(roleOptions ?? [], role, (next) => setFilters({ role: next }))] : [];
  // eslint-disable-next-line no-restricted-syntax -- the graph card needs the model's identity kept across renders.
  const model = useMemo(
    () => (built === null ? null : anchorColumns(role === ANY_LINK_ROLE ? built : keepRole(built, primaryAssetId, role), primaryAssetId, 'both')),
    [built, primaryAssetId, role],
  );

  return (
    <PrimaryAssetSection
      title={t`Dependencies with supporting assets`}
      view={view}
      onViewChange={onViewChange}
      actions={<Button priority="secondary" onClick={onLink}><Trans>Link supporting assets</Trans></Button>}
    >
      {view === 'list' && <SupportToPrimaryLinksCard primaryAssetId={primaryAssetId} assetName={primaryAssetName} bare />}
      {view === 'graph' && (
        <SectionGraphGrowth>
          {(growth) => (
            <DependencyGraphCard
              instanceKey="primary-asset-page:supports"
              extraHeight={growth}
              isRefreshing={isPlaceholderData}
              failure={isError
                ? {
                  title: t`Failed to load the dependency graph`,
                  description: t`An error occurred while computing the dependency chain. Please try again.`,
                  onRetry: () => void refetch(),
                }
                : undefined}
              layout="free"
              model={model}
              kept={model}
              depth={DEPENDENCY_GRAPH_MAX_DEPTH}
              onDepthChange={(next) => setHops(hopsFromDepth(next))}
              currentAssetId={primaryAssetId}
              keepsViewInAddress={false}
              arrangement={arrangement}
              marksCurrentAsset
              focusHops={{ value: hops, onChange: setHops }}
              focusOn={[primaryAssetId]}
              declaresDependencies
              blastRadius={{ show: onShowBlastRadius }}
              keepsStateAs={`supports:${primaryAssetId}`}
              toolbar={{ views: dependencyGraphViews('columns', () => undefined, { views: ['columns'] }) }}
              filters={{
                sections: roleSections,
                onClear: () => setFilters({ hops: PRIMARY_ASSET_PAGE_LIST_SEARCH_DEFAULTS.hops, role: ANY_LINK_ROLE }),
              }}
              emptyState={(
                <>
                  <p className="text-default-secondary"><Trans>{primaryAssetName} rests on no supporting asset yet.</Trans></p>
                  <Button priority="secondary" onClick={onLink}><Trans>Link supporting assets</Trans></Button>
                </>
              )}
            />
          )}
        </SectionGraphGrowth>
      )}
    </PrimaryAssetSection>
  );
};
