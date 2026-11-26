import { DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import { Paper, Spinner } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import { dependencyGraphViews } from '../../asset-dependencies/graph-view-options';
import { useUrlListFilters } from '../../../hooks';
import { BlastRadiusCard } from '../../asset-dependencies/components/blast-radius-card';
import { PrimaryAssetGraphCard } from '../../asset-dependencies/components/primary-asset-graph-card';
import { thresholdOfShownLinks } from '../../asset-dependencies/blast-radius-threshold-utils';
import { graphWrite } from '../../asset-dependencies/graph-view-address-utils';
import { useGraphView, withPreviousView } from '../../asset-dependencies/use-graph-view';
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
  const graphView = useGraphView({ views: ['columns', 'blast'], pageFocus: [requirementId] });
  const { hops } = filters;
  const { failing, reach, layout: view } = graphView;
  const hasScenario = failing.length > 0;
  const views = dependencyGraphViews(view, graphView.switchView, { views: ['columns', 'blast'], blastLabel: t`What can put it at stake (blast radius)` });
  const toolbar = withPreviousView({ views }, graphView.toolbarAction);
  const leaveScenario = (): void => graphView.write({ failing: [], reach: 'all' }, 'failing');
  const showBlastRadius = (assetIds: Array<string>, nextReach?: FocusHops): void => graphView.show(assetIds, nextReach);
  const showRequirementBlastRadius = (nextReach: FocusHops): void => graphView.write({ view: 'blast', failing: [], reach: nextReach }, 'view');
  const previousViewLabel = views.choices.find((choice) => choice.value === graphView.view)?.label;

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
          toolbar={toolbar}
        />
      )}
      {!hasScenario && view === 'blast' && (
        <RequirementBlastRadiusCard requirementId={requirementId} organizationId={organizationId} toolbar={toolbar} onShowBlastRadius={showBlastRadius} reach={reach} />
      )}
      {view === 'columns' && (
        <PrimaryAssetGraphCard
          views={views}
          onShowBlastRadius={showBlastRadius}
          organizationId={organizationId}
          assets={chain.assets}
          keptIds={keptIds}
          hiddenStrengths={filters.hiddenStrengths}
          onHiddenStrengthsChange={(hiddenStrengths) => setFilters({ hiddenStrengths, threshold: thresholdOfShownLinks(hiddenStrengths) }, graphWrite('filter'))}
          resourceType={filters.resourceType}
          onResourceTypeChange={(resourceType) => setFilters({ resourceType }, graphWrite('filter'))}
          requirementsLayer
          onRequirementsLayerChange={() => undefined}
          hiddenCriteria={[]}
          onHiddenCriteriaChange={() => undefined}
          focusRequirementId={requirementId}
          focusHops={{ value: hops, onChange: (next) => setFilters({ hops: next }, graphWrite('depth')), options: requirementHopOptions() }}
          focusOn={[requirementId]}
          onShowRequirementBlastRadius={showRequirementBlastRadius}
          onClearFilters={() => setFilters({ hops: REQUIREMENT_GRAPH_LIST_SEARCH_DEFAULTS.hops, hiddenStrengths: [], resourceType: ANY_RESOURCE_TYPE, threshold: undefined }, graphWrite('filter'))}
        />
      )}
    </div>
  );
};
