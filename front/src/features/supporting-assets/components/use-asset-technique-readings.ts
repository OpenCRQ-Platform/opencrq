import type { AssetCategory, CatalogueEdgeFunction, HiddenTechniqueVerdict } from '@app/module/client';
import { isTestFindingKind, listedTechniqueIds, techniquePertinence, techniqueVerdict, withCarriedParents } from '@app/module/client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { DrawerTechnique } from './technique-reading-drawer';
import type { TechniqueScoreFinding } from './technique-scores-utils';
import type { TechniqueTests } from './technique-tests-utils';
import { useTRPC } from '../../../lib';
import { tacticNamesByTechnique } from '../../finding-detail/attack-groups-utils';
import { countedMisconfigurations, countedTests, misconfigurationsByTechnique } from './technique-function-utils';

const NO_TESTS: TechniqueTests = { prevention: null, detection: null };

interface AssetTechniqueReadings {
  techniques: Array<DrawerTechnique>,
  findingsById: ReadonlyMap<string, TechniqueScoreFinding>,
  /** The cells the reader's markings hide, each with its own verdict and the one its row shows. */
  hidden: ReadonlyArray<HiddenTechniqueVerdict>,
  isLoading: boolean,
  /** A read failed: every verdict reads all of them, so none can be given. */
  isUnreadable: boolean,
}

/**
 * Every technique of the asset with its readings and its verdict: the ones its category carries, the
 * ones a vulnerability or a misconfiguration opens there and the ones OpenAEV tested there. Only what
 * the `kept` functions keep counts in the verdict and the pertinence; each reading stays on the row.
 */
export const useAssetTechniqueReadings = (
  categoryId: AssetCategory,
  supportingAssetId: string,
  kept: ReadonlyArray<CatalogueEdgeFunction>,
): AssetTechniqueReadings => {
  const trpc = useTRPC();
  const categoryQuery = useQuery(trpc.supportingAssets.getTechniquesByCategory.queryOptions({ categoryId }));
  const applicableQuery = useQuery(trpc.supportingAssets.getApplicableTechniquesForAsset.queryOptions({ assetId: supportingAssetId }));
  const scoresQuery = useQuery(trpc.findingScore.getAssetTechniqueScores.queryOptions(
    { supportingAssetId, functions: [...kept] },
    { placeholderData: keepPreviousData },
  ));
  const testsQuery = useQuery(trpc.findingScore.getAssetTechniqueTests.queryOptions({ supportingAssetId }));
  const misconfigurationsQuery = useQuery(trpc.measurementRules.getAssetMisconfigurationTechniques.queryOptions({ supportingAssetId }));
  const matrixQuery = useQuery(trpc.mitreAttack.getMatrix.queryOptions());
  const reads = [categoryQuery, applicableQuery, scoresQuery, testsQuery, misconfigurationsQuery, matrixQuery];
  const isLoading = reads.some((read) => read.isPending);
  // An empty fallback for a failed read would assert a reading nobody made.
  const isUnreadable = reads.some((read) => read.isError && read.data === undefined);
  const categoryTechniques = categoryQuery.data ?? [];
  const scoredTechniques = scoresQuery.data?.techniques ?? [];
  const misconfigurationRows = misconfigurationsQuery.data ?? [];
  const matrix = matrixQuery.data;
  const findingsById = new Map((scoresQuery.data?.findings ?? []).map((finding) => [finding.evidenceId, finding]));
  const testsById = new Map<string, TechniqueTests>((testsQuery.data?.techniques ?? []).map((technique) => [technique.mitreTechniqueId, technique]));
  const scoresById = new Map(scoredTechniques.map((cell) => [cell.mitreTechniqueId, cell]));
  const misconfigurationsById = misconfigurationsByTechnique(misconfigurationRows);
  const categoryIds = withCarriedParents(new Set(categoryTechniques.map((technique) => technique.id)), matrix?.techniques ?? []);
  const tacticsById = matrix === undefined ? new Map<string, Array<string>>() : tacticNamesByTechnique(matrix);

  // The tests name a technique by its id alone: the other reads lend it its name.
  const named = new Map<string, { externalId: string, name: string }>();
  for (const technique of [...(matrix?.techniques ?? []), ...(applicableQuery.data ?? []), ...categoryTechniques]) {
    named.set(technique.id, { externalId: technique.externalId, name: technique.name });
  }
  for (const technique of [...scoredTechniques, ...misconfigurationRows.map((row) => ({ ...row, externalId: row.techniqueExternalId }))]) {
    named.set(technique.mitreTechniqueId, { externalId: technique.externalId, name: technique.name });
  }
  const shownIds = listedTechniqueIds({
    carriedIds: categoryIds,
    findingTechniqueIds: [...(applicableQuery.data ?? []).map(({ id }) => id), ...scoresById.keys(), ...misconfigurationsById.keys()],
    testedIds: testsById.keys(),
    matrixIds: new Set((matrix?.techniques ?? []).map(({ id }) => id)),
  });

  const techniques = [...shownIds].flatMap((id): Array<DrawerTechnique> => {
    const label = named.get(id);
    if (label === undefined) {
      return [];
    }
    const scores = scoresById.get(id) ?? null;
    const tests = testsById.get(id) ?? NO_TESTS;
    const misconfigurations = misconfigurationsById.get(id) ?? [];
    const counted = countedTests(tests, kept);
    const openers = countedMisconfigurations(misconfigurations, kept);
    const misconfigured = openers.length > 0;
    const failedExpectationOnly = openers.every((opener) => isTestFindingKind(opener.findingKind));
    const pertinence = techniquePertinence(categoryId, categoryIds, id, { vulnerable: scores !== null, misconfigured, failedExpectationOnly });
    const inCategory = pertinence !== null;
    return [{
      id,
      ...label,
      tactics: tacticsById.get(id) ?? [],
      inCategory,
      pertinence,
      scores,
      tests,
      misconfigurations,
      verdict: techniqueVerdict({ inCategory, vulnerable: scores !== null, misconfigured, prevention: counted.prevention, detection: counted.detection }),
    }];
  });

  return { techniques, findingsById, hidden: scoresQuery.data?.hidden ?? [], isLoading, isUnreadable };
};
