import { Paper, Spinner } from '@filigran/design-system';
import type { FunctionComponent } from 'react';
import { useUrlListFilters } from '../../../hooks';
import { PrimaryAssetGraphCard } from '../../asset-dependencies/components/primary-asset-graph-card';
import { DependencyGraphDepthSelect } from '../../asset-dependencies/components/dependency-graph-card';
import { usePrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { requirementGraphListSearchSchema } from '../requirement-graph-list-search';
import { requirementTargets, upstreamWithin } from '../requirement-reach-utils';

interface RequirementGraphTabProps {
  requirementId: string,
  organizationId: string,
}

/** The requirement, the primary assets it covers and those they depend on within the depth: everything whose outage reaches it. */
export const RequirementGraphTab: FunctionComponent<RequirementGraphTabProps> = ({ requirementId, organizationId }) => {
  const chain = usePrimaryAssetChain(organizationId);
  const { filters, setFilters } = useUrlListFilters(requirementGraphListSearchSchema);

  if (chain === null) {
    return <Paper className="flex justify-center p-10"><Spinner /></Paper>;
  }
  const targetIds = requirementTargets(chain.model, requirementId).map((link) => link.target);
  const keptIds = upstreamWithin(chain.links, targetIds, filters.depth);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <DependencyGraphDepthSelect depth={filters.depth} onDepthChange={(depth) => setFilters({ depth })} />
      </div>
      <PrimaryAssetGraphCard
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
      />
    </div>
  );
};
