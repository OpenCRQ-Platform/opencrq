import { DEPENDENCY_GRAPH_DEFAULT_DEPTH, DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import { Paper, Spinner } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { DependencyGraphView } from '../../asset-dependencies/graph-view-options';
import { dependencyGraphViews } from '../../asset-dependencies/graph-view-options';
import { useUrlListFilters } from '../../../hooks';
import { BlastRadiusCard } from '../../asset-dependencies/components/blast-radius-card';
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
  const { resetShown: resetBlastThreshold } = useBlastThreshold();
  const [isReadInReverse, setIsReadInReverse] = useState(false);
  const { failing } = filters;
  const hasScenario = failing.length > 0;
  const view: DependencyGraphView = hasScenario || isReadInReverse ? 'blast' : 'columns';
  const switchView = (next: DependencyGraphView): void => {
    setIsReadInReverse(next === 'blast');
    if (hasScenario) {
      setFilters({ failing: [] });
    }
  };
  const views = dependencyGraphViews(view, switchView, { views: ['columns', 'blast'], blastLabel: t`What can put it at stake (blast radius)` });
  const leaveScenario = (): void => setFilters({ failing: [] });
  const showBlastRadius = (assetIds: Array<string>): void => setFilters({ failing: assetIds });
  const previousViewLabel = views.choices.find((choice) => choice.value === (isReadInReverse ? 'blast' : 'columns'))?.label;

  if (chain === null) {
    return <Paper className="flex justify-center p-10"><Spinner /></Paper>;
  }
  const targetIds = requirementTargets(chain.model, requirementId).map((link) => link.target);
  const keptIds = upstreamWithin(chain.links, targetIds, filters.depth);

  return (
    <div className="flex flex-col gap-4">
      {hasScenario && (
        <BlastRadiusCard
          organizationId={organizationId}
          failingIds={failing}
          onFailingIdsChange={showBlastRadius}
          onLeave={leaveScenario}
          previousViewLabel={previousViewLabel}
          toolbar={{ views }}
        />
      )}
      {!hasScenario && view === 'blast' && (
        <RequirementBlastRadiusCard requirementId={requirementId} organizationId={organizationId} toolbar={{ views }} onShowBlastRadius={showBlastRadius} />
      )}
      {view === 'columns' && (
        <PrimaryAssetGraphCard
          views={views}
          onShowBlastRadius={showBlastRadius}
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
            resetBlastThreshold();
          }}
        />
      )}
    </div>
  );
};
