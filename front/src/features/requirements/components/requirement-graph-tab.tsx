import { DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import { Paper, Spinner } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import { useState } from 'react';
import type { DependencyGraphView } from '../../asset-dependencies/graph-view-options';
import { dependencyGraphViews } from '../../asset-dependencies/graph-view-options';
import { useUrlListFilters } from '../../../hooks';
import { BlastRadiusCard } from '../../asset-dependencies/components/blast-radius-card';
import { PrimaryAssetGraphCard } from '../../asset-dependencies/components/primary-asset-graph-card';
import { useBlastThreshold } from '../../asset-dependencies/blast-radius-threshold';
import { ANY_RESOURCE_TYPE } from '../../asset-dependencies/primary-to-primary-links-utils';
import { usePrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { REQUIREMENT_GRAPH_LIST_SEARCH_DEFAULTS, requirementGraphListSearchSchema } from '../requirement-graph-list-search';
import { requirementHopOptions } from '../requirement-hop-options';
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
  const { failing, hops, reach } = filters;
  const hasScenario = failing.length > 0;
  const view: DependencyGraphView = hasScenario || isReadInReverse ? 'blast' : 'columns';
  const switchView = (next: DependencyGraphView): void => {
    setIsReadInReverse(next === 'blast');
    setFilters({ failing: [], reach: 'all' });
  };
  const views = dependencyGraphViews(view, switchView, { views: ['columns', 'blast'], blastLabel: t`What can put it at stake (blast radius)` });
  const leaveScenario = (): void => setFilters({ failing: [], reach: 'all' });
  const showBlastRadius = (assetIds: Array<string>, nextReach?: FocusHops): void => setFilters(nextReach === undefined ? { failing: assetIds } : { failing: assetIds, reach: nextReach });
  const showRequirementBlastRadius = (nextReach: FocusHops): void => {
    setIsReadInReverse(true);
    setFilters({ failing: [], reach: nextReach });
  };
  const previousViewLabel = views.choices.find((choice) => choice.value === (isReadInReverse ? 'blast' : 'columns'))?.label;

  if (chain === null) {
    return <Paper className="flex justify-center p-10"><Spinner /></Paper>;
  }
  const targetIds = requirementTargets(chain.model, requirementId).map((link) => link.target);
  // The requirement's assets are the first link, so the assets they depend on are the second.
  const keptIds = upstreamWithin(chain.links, targetIds, hops === 'all' ? DEPENDENCY_GRAPH_MAX_DEPTH : hops - 1);

  return (
    <div className="flex flex-col gap-4">
      {hasScenario && (
        <BlastRadiusCard
          organizationId={organizationId}
          failingIds={failing}
          reach={reach}
          onFailingIdsChange={showBlastRadius}
          onLeave={leaveScenario}
          previousViewLabel={previousViewLabel}
          toolbar={{ views }}
        />
      )}
      {!hasScenario && view === 'blast' && (
        <RequirementBlastRadiusCard requirementId={requirementId} organizationId={organizationId} toolbar={{ views }} onShowBlastRadius={showBlastRadius} reach={reach} />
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
          focusHops={{ value: hops, onChange: (next) => setFilters({ hops: next }), options: requirementHopOptions() }}
          focusOn={[requirementId]}
          onShowRequirementBlastRadius={showRequirementBlastRadius}
          onClearFilters={() => {
            setFilters({ hops: REQUIREMENT_GRAPH_LIST_SEARCH_DEFAULTS.hops, hiddenStrengths: [], resourceType: ANY_RESOURCE_TYPE });
            resetBlastThreshold();
          }}
        />
      )}
    </div>
  );
};
