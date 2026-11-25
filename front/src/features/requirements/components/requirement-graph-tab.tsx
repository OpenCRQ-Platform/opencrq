import { Paper, Spinner } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { DependencyGraphView } from '../../asset-dependencies/graph-view-options';
import { dependencyGraphViews } from '../../asset-dependencies/graph-view-options';
import { usePersistedView, useUrlListFilters } from '../../../hooks';
import { PrimaryAssetGraphCard } from '../../asset-dependencies/components/primary-asset-graph-card';
import { DependencyGraphDepthSelect } from '../../asset-dependencies/components/dependency-graph-card';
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
  const { view, setView } = usePersistedView<DependencyGraphView>('requirement-graph-view', 'columns', ['columns', 'blast']);
  const views = dependencyGraphViews(view, setView, { views: ['columns', 'blast'], blastLabel: t`What can put it at stake (blast radius)` });

  if (chain === null) {
    return <Paper className="flex justify-center p-10"><Spinner /></Paper>;
  }
  const targetIds = requirementTargets(chain.model, requirementId).map((link) => link.target);
  const keptIds = upstreamWithin(chain.links, targetIds, filters.depth);

  return (
    <div className="flex flex-col gap-4">
      {view === 'columns' && (
        <div className="flex flex-wrap items-center gap-3">
          <DependencyGraphDepthSelect depth={filters.depth} onDepthChange={(depth) => setFilters({ depth })} />
        </div>
      )}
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
        />
      )}
    </div>
  );
};
