import { useQuery } from '@tanstack/react-query';
import type { BreakingScenario, GraphRequirement as RequirementRow } from '../requirements/requirements-graph-utils';
import type { PrimaryGraphAsset, PrimaryGraphLink, PrimaryGraphModel } from './primary-asset-graph-utils';
import { useTRPC } from '../../lib';
import { buildPrimaryAssetGraph } from './primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE } from './primary-to-primary-links-utils';

export interface PrimaryAssetChain {
  assets: ReadonlyArray<PrimaryGraphAsset>,
  links: ReadonlyArray<PrimaryGraphLink>,
  /** Every asset of the risk scope kept, every strength and criterion shown, the requirements layer on. */
  model: PrimaryGraphModel,
  /** The requirements of the risk scope, as a requirement's panel reads them. */
  requirements: ReadonlyArray<RequirementRow>,
  /** The scenarios breaking each broken requirement, by requirement id. */
  brokenBy: ReadonlyMap<string, ReadonlyArray<BreakingScenario>>,
}

export interface PrimaryAssetChainState {
  /** `null` while any of the reads loads, and for good when one fails. */
  chain: PrimaryAssetChain | null,
  failed: boolean,
  retry: () => void,
}

export const usePrimaryAssetChainState = (organizationId: string): PrimaryAssetChainState => {
  const trpc = useTRPC();
  const assetsQuery = useQuery(trpc.primaryAssets.getPrimaryAssets.queryOptions({ organizationId }));
  const linksQuery = useQuery(trpc.assetDependencies.getPrimaryToPrimaryLinksOfOrganization.queryOptions({ organizationId }));
  const requirementsQuery = useQuery(trpc.requirements.getRequirements.queryOptions({ organizationId }));
  const brokenQuery = useQuery(trpc.requirements.getBrokenRequirementsInScope.queryOptions({ organizationId }));
  const queries = [assetsQuery, linksQuery, requirementsQuery, brokenQuery];
  const { data: assets } = assetsQuery;
  const { data: links } = linksQuery;
  const { data: requirements } = requirementsQuery;
  const { data: broken } = brokenQuery;
  if (assets === undefined || links === undefined || requirements === undefined || broken === undefined) {
    return {
      chain: null,
      failed: queries.some((query) => query.isError),
      retry: () => {
        for (const query of queries.filter((candidate) => candidate.isError)) {
          void query.refetch();
        }
      },
    };
  }
  const model = buildPrimaryAssetGraph(
    assets,
    links,
    { keptIds: new Set(assets.map((asset) => asset.id)), hiddenStrengths: new Set(), resourceType: ANY_RESOURCE_TYPE },
    { requirements, brokenIds: new Set(broken.map((row) => row.requirementId)), hiddenCriteria: new Set() },
  );
  return { chain: { assets, links, model, requirements, brokenBy: new Map(broken.map((row) => [row.requirementId, row.riskScenarios])) }, failed: false, retry: () => undefined };
};

/** The primary assets of a risk scope, the links between them and their requirements, `null` while any of them loads. */
export const usePrimaryAssetChain = (organizationId: string): PrimaryAssetChain | null => usePrimaryAssetChainState(organizationId).chain;
