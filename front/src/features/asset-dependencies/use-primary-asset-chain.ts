import { useQuery } from '@tanstack/react-query';
import type { BreakingScenario } from '../requirements/requirements-graph-utils';
import type { GraphRequirement, PrimaryGraphAsset, PrimaryGraphLink, PrimaryGraphModel } from './primary-asset-graph-utils';
import { useTRPC } from '../../lib';
import { buildPrimaryAssetGraph } from './primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE } from './primary-to-primary-links-utils';

export interface PrimaryAssetChain {
  assets: ReadonlyArray<PrimaryGraphAsset>,
  links: ReadonlyArray<PrimaryGraphLink>,
  requirements: ReadonlyArray<GraphRequirement>,
  /** Every asset of the risk scope kept, every strength and criterion shown, the requirements layer on. */
  model: PrimaryGraphModel,
  /** The scenarios breaking each broken requirement, by requirement id. */
  brokenBy: ReadonlyMap<string, ReadonlyArray<BreakingScenario>>,
}

/** The primary assets of a risk scope, the links between them and their requirements, `null` while any of them loads. */
export const usePrimaryAssetChain = (organizationId: string): PrimaryAssetChain | null => {
  const trpc = useTRPC();
  const { data: assets } = useQuery(trpc.primaryAssets.getPrimaryAssets.queryOptions({ organizationId }));
  const { data: links } = useQuery(trpc.assetDependencies.getPrimaryToPrimaryLinksOfOrganization.queryOptions({ organizationId }));
  const { data: requirements } = useQuery(trpc.requirements.getRequirements.queryOptions({ organizationId }));
  const { data: broken } = useQuery(trpc.requirements.getBrokenRequirementsInScope.queryOptions({ organizationId }));
  if (assets === undefined || links === undefined || requirements === undefined || broken === undefined) {
    return null;
  }
  const model = buildPrimaryAssetGraph(
    assets,
    links,
    { keptIds: new Set(assets.map((asset) => asset.id)), hiddenStrengths: new Set(), resourceType: ANY_RESOURCE_TYPE },
    { requirements, brokenIds: new Set(broken.map((row) => row.requirementId)), hiddenCriteria: new Set() },
  );
  return { assets, links, requirements, model, brokenBy: new Map(broken.map((row) => [row.requirementId, row.riskScenarios])) };
};
