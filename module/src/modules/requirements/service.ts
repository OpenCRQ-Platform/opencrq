import { diffSets, newError, StructuredError } from '@app/utils';
import { uuidv7 } from 'uuidv7';
import type { InferRepository } from '../../registry';
import type { RequirementUpdate } from './repository';
import { defineService } from '../../registry';
import { requireTenantId } from '../../security';
import { requirementsRepository } from './repository';

export interface RequirementWriteValues {
  name: string,
  description: string | null,
  interestedPartyIds: Array<string>,
  protectsConfidentiality: boolean,
  protectsIntegrity: boolean,
  protectsAvailability: boolean,
  primaryAssetIds: Array<string>,
  businessValueCategoryIds: Array<string>,
  lossDriverIds: Array<string>,
}

/** A requirement is owed to somebody: it keeps at least one interested party. */
export class RequirementWithoutInterestedPartyError extends StructuredError {
  override readonly name: string = 'RequirementWithoutInterestedPartyError';

  constructor() {
    super('A requirement keeps at least one interested party', { data: {} });
  }
}

/** A requirement that targets nothing could never be broken: it keeps at least one target. */
export class RequirementWithoutTargetError extends StructuredError {
  override readonly name: string = 'RequirementWithoutTargetError';

  constructor() {
    super('A requirement keeps at least one target', { data: {} });
  }
}

type RequirementsRepo = InferRepository<typeof requirementsRepository>;

const withRelations = async <T extends { id: string }>(repo: RequirementsRepo, rows: Array<T>) => {
  if (rows.length === 0) {
    return [];
  }
  const ids = rows.map((row) => row.id);
  const [targets, drivers, parties] = await Promise.all([repo.findTargets(ids), repo.findLossDrivers(ids), repo.findInterestedParties(ids)]);
  return rows.map((row) => ({
    ...row,
    interestedParties: parties.filter((party) => party.requirementId === row.id).map(({ id, name }) => ({ id, name })),
    primaryAssets: targets.flatMap((target) => (target.requirementId === row.id && target.primaryAsset ? [target.primaryAsset] : [])),
    businessValueCategories: targets.flatMap((target) => (target.requirementId === row.id && target.businessValueCategory ? [target.businessValueCategory] : [])),
    lossDrivers: drivers.filter((driver) => driver.requirementId === row.id).map(({ id, name }) => ({ id, name })),
  }));
};

export const requirementsService = defineService(
  'requirements',
  requirementsRepository,
).implement({
  createRequirement: async ({ atomic, eventOrigin }, values: RequirementWriteValues & { id: string, organizationId: string }) => {
    const tenantId = requireTenantId(eventOrigin);
    const { primaryAssetIds, businessValueCategoryIds, lossDriverIds, interestedPartyIds, ...fields } = values;
    const requirementId = fields.id;
    if (interestedPartyIds.length === 0) {
      throw new RequirementWithoutInterestedPartyError();
    }
    await atomic(async ({ repo }) => {
      await repo.validateOrganization(fields.organizationId);
      await repo.validateInterestedPartyIds(fields.organizationId, interestedPartyIds);
      await repo.validatePrimaryAssetIds(fields.organizationId, primaryAssetIds);
      await repo.validateBusinessValueCategoryIds(businessValueCategoryIds);
      await repo.validateLossDriverIds(lossDriverIds);
      await repo.insertRequirement({ ...fields, tenantId });
      await repo.insertInterestedPartyLinks([...new Set(interestedPartyIds)].map((interestedPartyId) => ({ tenantId, requirementId, interestedPartyId })));
      const targets = [
        ...[...new Set(primaryAssetIds)].map((primaryAssetId) => ({ id: uuidv7(), tenantId, requirementId, primaryAssetId })),
        ...[...new Set(businessValueCategoryIds)].map((businessValueCategoryId) => ({ id: uuidv7(), tenantId, requirementId, businessValueCategoryId })),
      ];
      if (targets.length > 0) {
        await repo.insertTargets(targets);
      }
      if (lossDriverIds.length > 0) {
        await repo.insertLossDriverActivations([...new Set(lossDriverIds)].map((lossDriverId) => ({ tenantId, requirementId, lossDriverId })));
      }
    });
  },

  /** Targets, interested parties and loss drivers are written as a difference, so an unchanged set rings nothing. */
  updateRequirement: async ({ atomic, eventOrigin }, id: string, values: Partial<RequirementWriteValues>) => {
    const tenantId = requireTenantId(eventOrigin);
    const { primaryAssetIds, businessValueCategoryIds, lossDriverIds, interestedPartyIds, ...fields } = values;
    if (interestedPartyIds !== undefined && interestedPartyIds.length === 0) {
      throw new RequirementWithoutInterestedPartyError();
    }
    await atomic(async ({ repo }) => {
      const current = await repo.findRequirementById(id);
      if (!current) {
        throw newError('Access Denied');
      }
      const changes: RequirementUpdate = fields;
      if (Object.keys(changes).length > 0) {
        await repo.updateRequirement(id, changes);
      }
      if (primaryAssetIds !== undefined || businessValueCategoryIds !== undefined) {
        const existing = await repo.findTargets([id]);
        const removed: Array<string> = [];
        if (primaryAssetIds !== undefined) {
          const byAsset = new Map(existing.flatMap((row) => (row.primaryAsset ? [[row.primaryAsset.id, row.id] as const] : [])));
          const { toAdd, toRemove } = diffSets([...byAsset.keys()], primaryAssetIds);
          await repo.validatePrimaryAssetIds(current.organizationId, toAdd);
          removed.push(...toRemove.flatMap((assetId) => byAsset.get(assetId) ?? []));
          if (toAdd.length > 0) {
            await repo.insertTargets(toAdd.map((primaryAssetId) => ({ id: uuidv7(), tenantId, requirementId: id, primaryAssetId })));
          }
        }
        if (businessValueCategoryIds !== undefined) {
          const byCategory = new Map(existing.flatMap((row) => (row.businessValueCategory ? [[row.businessValueCategory.id, row.id] as const] : [])));
          const { toAdd, toRemove } = diffSets([...byCategory.keys()], businessValueCategoryIds);
          await repo.validateBusinessValueCategoryIds(toAdd);
          removed.push(...toRemove.flatMap((categoryId) => byCategory.get(categoryId) ?? []));
          if (toAdd.length > 0) {
            await repo.insertTargets(toAdd.map((businessValueCategoryId) => ({ id: uuidv7(), tenantId, requirementId: id, businessValueCategoryId })));
          }
        }
        if (removed.length > 0) {
          await repo.deleteTargets(removed);
        }
      }
      if (interestedPartyIds !== undefined) {
        const existing = (await repo.findInterestedParties([id])).map((row) => row.id);
        const { toAdd, toRemove } = diffSets(existing, interestedPartyIds);
        await repo.validateInterestedPartyIds(current.organizationId, toAdd);
        if (toRemove.length > 0) {
          await repo.deleteInterestedPartyLinks(id, toRemove);
        }
        if (toAdd.length > 0) {
          await repo.insertInterestedPartyLinks(toAdd.map((interestedPartyId) => ({ tenantId, requirementId: id, interestedPartyId })));
        }
      }
      if (lossDriverIds !== undefined) {
        const existing = (await repo.findLossDrivers([id])).map((row) => row.id);
        const { toAdd, toRemove } = diffSets(existing, lossDriverIds);
        await repo.validateLossDriverIds(toAdd);
        if (toRemove.length > 0) {
          await repo.deleteLossDriverActivations(id, toRemove);
        }
        if (toAdd.length > 0) {
          await repo.insertLossDriverActivations(toAdd.map((lossDriverId) => ({ tenantId, requirementId: id, lossDriverId })));
        }
      }
    });
  },

  /** A requirement already naming the asset is left as it is. */
  linkPrimaryAsset: async ({ atomic, eventOrigin }, primaryAssetId: string, requirementIds: Array<string>) => {
    const tenantId = requireTenantId(eventOrigin);
    await atomic(async ({ repo }) => {
      const targets = await repo.findTargets(requirementIds);
      const added = [];
      for (const requirementId of new Set(requirementIds)) {
        const current = await repo.findRequirementById(requirementId);
        if (!current) {
          throw newError('Access Denied');
        }
        await repo.validatePrimaryAssetIds(current.organizationId, [primaryAssetId]);
        if (!targets.some((target) => target.requirementId === requirementId && target.primaryAsset?.id === primaryAssetId)) {
          added.push({ id: uuidv7(), tenantId, requirementId, primaryAssetId });
        }
      }
      if (added.length > 0) {
        await repo.insertTargets(added);
      }
    });
  },

  unlinkPrimaryAsset: async ({ atomic }, primaryAssetId: string, requirementId: string) => {
    await atomic(async ({ repo }) => {
      const targets = await repo.findTargets([requirementId]);
      const target = targets.find((candidate) => candidate.primaryAsset?.id === primaryAssetId);
      if (target === undefined) {
        return;
      }
      if (targets.length === 1) {
        throw new RequirementWithoutTargetError();
      }
      await repo.deleteTargets([target.id]);
    });
  },

  deleteRequirements: async ({ repo }, ids: Array<string>) => await repo.deleteRequirements(ids),

  getRequirements: async ({ repo }, organizationId: string) =>
    await withRelations(repo, await repo.findRequirements(organizationId)),

  getRequirement: async ({ repo }, id: string) => {
    const row = await repo.findRequirementById(id);
    return row ? (await withRelations(repo, [row])).at(0) : undefined;
  },

  getBrokenRequirements: async ({ repo }, riskScenarioId: string) => {
    const broken = await repo.findBrokenRequirementsForScenario(riskScenarioId);
    if (broken.length === 0) {
      return [];
    }
    const ids = broken.map((row) => row.id);
    const [drivers, parties] = await Promise.all([repo.findLossDrivers(ids), repo.findInterestedParties(ids)]);
    return broken.map((row) => ({
      ...row,
      interestedParties: parties.filter((party) => party.requirementId === row.id).map(({ id, name }) => ({ id, name })),
      lossDrivers: drivers.filter((driver) => driver.requirementId === row.id).map(({ id, name }) => ({ id, name })),
    }));
  },

  /** The requirements of the risk scope broken by at least one of its scenarios, each with those scenarios ordered by name. */
  getBrokenRequirementsInScope: async ({ repo }, organizationId: string) => {
    const pairs = await repo.findBrokenRequirementsForScope(organizationId);
    const byRequirement = new Map<string, Map<string, { id: string, name: string }>>();
    for (const pair of pairs) {
      const scenarios = byRequirement.get(pair.requirementId) ?? new Map<string, { id: string, name: string }>();
      scenarios.set(pair.riskScenarioId, { id: pair.riskScenarioId, name: pair.riskScenarioName });
      byRequirement.set(pair.requirementId, scenarios);
    }
    return [...byRequirement].map(([requirementId, scenarios]) => ({ requirementId, riskScenarios: [...scenarios.values()] }));
  },

  /**
   * The risk scope's scenarios as the graphs draw them: outcome and the criteria it reaches, the
   * primary assets targeted, the requirements broken (by the rule of `getBrokenRequirementsInScope`)
   * and the latest annual loss.
   */
  getScenarioGraphInScope: async ({ repo }, organizationId: string) => {
    const [scenarios, targets, pairs] = await Promise.all([
      repo.findScenariosOfScope(organizationId),
      repo.findScenarioTargetsOfScope(organizationId),
      repo.findBrokenRequirementsForScope(organizationId),
    ]);
    const group = <T>(rows: ReadonlyArray<T>, keyOf: (row: T) => string, valueOf: (row: T) => string): Map<string, Array<string>> => {
      const grouped = new Map<string, Set<string>>();
      for (const row of rows) {
        grouped.set(keyOf(row), (grouped.get(keyOf(row)) ?? new Set<string>()).add(valueOf(row)));
      }
      return new Map([...grouped].map(([key, values]) => [key, [...values]]));
    };
    const targetsOf = group(targets, (row) => row.riskScenarioId, (row) => row.primaryAssetId);
    const brokenOf = group(pairs, (row) => row.riskScenarioId, (row) => row.requirementId);
    return scenarios.map((scenario) => ({
      id: scenario.id,
      name: scenario.name,
      attackOutcome: { id: scenario.attackOutcomeId, name: scenario.attackOutcomeName },
      reachedCriteria: ([
        ['confidentiality', scenario.reachesConfidentiality],
        ['integrity', scenario.reachesIntegrity],
        ['availability', scenario.reachesAvailability],
      ] as const).filter(([, reach]) => reach !== 'none').map(([criterion]) => criterion),
      primaryAssetIds: targetsOf.get(scenario.id) ?? [],
      brokenRequirementIds: brokenOf.get(scenario.id) ?? [],
      annualLoss: scenario.annualLoss,
    }));
  },
});
