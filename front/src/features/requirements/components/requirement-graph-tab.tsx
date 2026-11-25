import { DEPENDENCY_GRAPH_DEFAULT_DEPTH, DEPENDENCY_GRAPH_MAX_DEPTH, PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { Paper, Spinner } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { DependencyGraphView } from '../../asset-dependencies/graph-view-options';
import { dependencyGraphViews } from '../../asset-dependencies/graph-view-options';
import { usePersistedView, useUrlListFilters } from '../../../hooks';
import { PrimaryAssetGraphCard } from '../../asset-dependencies/components/primary-asset-graph-card';
import { useBlastThreshold } from '../../asset-dependencies/blast-radius-threshold';
import { depthFilter } from '../../asset-dependencies/components/graph-filter-sections';
import { ANY_RESOURCE_TYPE } from '../../asset-dependencies/primary-to-primary-links-utils';
import { usePrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { requirementGraphListSearchSchema } from '../requirement-graph-list-search';
import { requirementTargets, upstreamWithin } from '../requirement-reach-utils';
import { RequirementBlastRadiusCard } from './requirement-blast-radius-card';

interface RequirementGraphTabProps {
  requirementId: string,
  organizationId: string,
}

/** The requirement, the primary assets it covers and those they depend on within the depth: everything whose outage reaches it. */
export const RequirementGraphTab: FunctionComponent<RequirementGraphTabProps> = ({ requirementId, organizationId }) => {
  const chain = usePrimaryAssetChain(organizationId);
  const { filters, setFilters } = useUrlListFilters(requirementGraphListSearchSchema);
  const { setShown: setBlastThreshold } = useBlastThreshold();
  const { view, setView } = usePersistedView<DependencyGraphView>('requirement-graph-view', 'columns', ['columns', 'blast']);
  const views = dependencyGraphViews(view, setView, { views: ['columns', 'blast'], blastLabel: t`What can put it at stake (blast radius)` });

  if (chain === null) {
    return <Paper className="flex justify-center p-10"><Spinner /></Paper>;
  }
  const targetIds = requirementTargets(chain.model, requirementId).map((link) => link.target);
  const keptIds = upstreamWithin(chain.links, targetIds, filters.depth);

  return (
    <div className="flex flex-col gap-4">
      {view === 'blast' && <RequirementBlastRadiusCard requirementId={requirementId} organizationId={organizationId} toolbar={{ views }} />}
      {view === 'columns' && (
        <PrimaryAssetGraphCard
          views={views}
          organizationId={organizationId}
          assets={chain.assets}
          keptIds={keptIds}
          hiddenStrengths={filters.hiddenStrengths}
          onHiddenStrengthsChange={(hiddenStrengths) => setFilters({ hiddenStrengths })}
          resourceType={filters.resourceType}
          onResourceTypeChange={(resourceType) => setFilters({ resourceType })}
          requirementsLayer
          onRequirementsLayerChange={() => undefined}
          hiddenCriteria={[]}
          onHiddenCriteriaChange={() => undefined}
          focusRequirementId={requirementId}
          appliedFilters={[plural(filters.depth, { one: 'Depth of # level', other: 'Depth of # levels' })]}
          extraFilters={[depthFilter(filters.depth, DEPENDENCY_GRAPH_DEFAULT_DEPTH, DEPENDENCY_GRAPH_MAX_DEPTH, (depth) => setFilters({ depth }))]}
          onClearFilters={() => {
            setFilters({ depth: DEPENDENCY_GRAPH_DEFAULT_DEPTH, hiddenStrengths: [], resourceType: ANY_RESOURCE_TYPE });
            setBlastThreshold(PRIMARY_TO_PRIMARY_LINK_STRENGTHS);
          }}
        />
      )}
    </div>
  );
};
