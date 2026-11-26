import type { EventOrigin, RequirementWriteValues } from '@app/module';
import {
  AttackOutcome_Espionage,
  AttackOutcome_ServiceDisruption,
  BusinessValueCategory_OperationsAndServices,
  BusinessValueCategory_ServicesUnderCommitments,
  deriveSeedId,
  LossDriver_ContractualPenalties,
  LossDriver_LitigationDefense,
  requirementLossDriverActivations,
  requirementTargets,
} from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenant, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

describe('Requirements', () => {
  let adminOrigin: EventOrigin;
  let adminUserId: string;
  let tenantId: string;
  let organizationId: string;

  const seeded = (catalogId: string) => deriveSeedId(tenantId, catalogId);

  beforeEach(async () => {
    await truncateAllTables(db);
    partyOfScope.clear();
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;
    tenantId = setup.tenantId;
    organizationId = uuidv7();
    await services.withOrigin(adminOrigin).organizations.createOrganizations([{ id: organizationId, name: 'Scope' }]);
  });

  const createAsset = async (name: string, categoryCatalogIds: Array<string>, scopeId = organizationId) => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).primaryAssets.createPrimaryAsset({
      id,
      organizationId: scopeId,
      name,
      description: null,
      ownerId: null,
      businessValueCategoryIds: categoryCatalogIds.map(seeded),
    });
    return id;
  };

  const partyOfScope = new Map<string, string>();

  const createParty = async (name: string, scopeId = organizationId) => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).interestedParties.createInterestedParty({ id, organizationId: scopeId, name, description: null });
    return id;
  };

  const createRequirement = async (values: Partial<RequirementWriteValues>, scopeId = organizationId) => {
    const id = uuidv7();
    if (values.interestedPartyIds === undefined && !partyOfScope.has(scopeId)) {
      partyOfScope.set(scopeId, await createParty('Acme Corp', scopeId));
    }
    await services.withOrigin(adminOrigin).requirements.createRequirement({
      id,
      organizationId: scopeId,
      name: 'Hosting availability commitment',
      description: null,
      interestedPartyIds: [partyOfScope.get(scopeId)!],
      protectsConfidentiality: false,
      protectsIntegrity: false,
      protectsAvailability: true,
      primaryAssetIds: [],
      businessValueCategoryIds: [],
      lossDriverIds: [seeded(LossDriver_ContractualPenalties)],
      ...values,
    });
    return id;
  };

  const createScenario = async (attackOutcomeCatalogId: string, primaryAssetIds: Array<string>) => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).riskScenarios.createRiskScenario({
      id,
      organizationId,
      name: `Scenario ${id.substring(0, 8)}`,
      description: null,
      attackOutcomeId: seeded(attackOutcomeCatalogId),
      primaryAssetIds,
    });
    return id;
  };

  const brokenNames = async (riskScenarioId: string) =>
    (await services.withOrigin(adminOrigin).requirements.getBrokenRequirements(riskScenarioId)).map((requirement) => requirement.name);

  describe('CRUD', () => {
    it('should create a requirement with its targets and loss drivers, and read it back', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const id = await createRequirement({
        description: '99.9% availability',
        primaryAssetIds: [assetId],
        businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)],
        lossDriverIds: [seeded(LossDriver_ContractualPenalties), seeded(LossDriver_LitigationDefense)],
      });

      const requirement = await services.withOrigin(adminOrigin).requirements.getRequirement(id);
      expect(requirement).toMatchObject({
        name: 'Hosting availability commitment',
        description: '99.9% availability',
        protectsAvailability: true,
        protectsConfidentiality: false,
      });
      expect(requirement!.interestedParties).toEqual([{ id: partyOfScope.get(organizationId), name: 'Acme Corp' }]);
      expect(requirement!.primaryAssets).toEqual([{ id: assetId, name: 'Hosting platform' }]);
      expect(requirement!.businessValueCategories.map((category) => category.code)).toEqual(['services-under-commitments']);
      expect(requirement!.lossDrivers.map((driver) => driver.id).toSorted())
        .toEqual([seeded(LossDriver_ContractualPenalties), seeded(LossDriver_LitigationDefense)].toSorted());

      const listed = await services.withOrigin(adminOrigin).requirements.getRequirements(organizationId);
      expect(listed.map((row) => row.id)).toEqual([id]);
    });

    it('should edit its fields, targets and loss drivers as a difference', async () => {
      const firstId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const secondId = await createAsset('Billing', [BusinessValueCategory_OperationsAndServices]);
      const id = await createRequirement({ primaryAssetIds: [firstId] });
      const [keptTarget] = await db.select({ id: requirementTargets.id }).from(requirementTargets).where(eq(requirementTargets.primaryAssetId, firstId));

      await services.withOrigin(adminOrigin).requirements.updateRequirement(id, {
        name: 'Renamed',
        protectsIntegrity: true,
        primaryAssetIds: [firstId, secondId],
        businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)],
        lossDriverIds: [seeded(LossDriver_LitigationDefense)],
      });

      const requirement = await services.withOrigin(adminOrigin).requirements.getRequirement(id);
      expect(requirement).toMatchObject({ name: 'Renamed', protectsIntegrity: true, protectsAvailability: true });
      expect(requirement!.primaryAssets.map((asset) => asset.id).toSorted()).toEqual([firstId, secondId].toSorted());
      expect(requirement!.businessValueCategories).toHaveLength(1);
      expect(requirement!.lossDrivers.map((driver) => driver.id)).toEqual([seeded(LossDriver_LitigationDefense)]);
      const stillThere = await db.select({ id: requirementTargets.id }).from(requirementTargets).where(eq(requirementTargets.id, keptTarget.id));
      expect(stillThere).toHaveLength(1);
    });

    it('should change who it is owed to alone, leaving its other values and loss drivers as they are', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const id = await createRequirement({ primaryAssetIds: [assetId], lossDriverIds: [] });
      const regulatorId = await createParty('Regulator');

      await services.withOrigin(adminOrigin).requirements.updateRequirement(id, { interestedPartyIds: [regulatorId] });

      const requirement = await services.withOrigin(adminOrigin).requirements.getRequirement(id);
      expect(requirement!.interestedParties.map((party) => party.name)).toEqual(['Regulator']);
      expect(requirement!.primaryAssets.map((asset) => asset.id)).toEqual([assetId]);
      expect(requirement!.lossDrivers).toEqual([]);
    });

    it('should delete a requirement with its targets and loss driver rows', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const id = await createRequirement({ primaryAssetIds: [assetId] });

      await services.withOrigin(adminOrigin).requirements.deleteRequirements([id]);

      expect(await services.withOrigin(adminOrigin).requirements.getRequirement(id)).toBeUndefined();
      expect(await db.select().from(requirementTargets).where(eq(requirementTargets.requirementId, id))).toEqual([]);
      expect(await db.select().from(requirementLossDriverActivations).where(eq(requirementLossDriverActivations.requirementId, id))).toEqual([]);
    });

    it('should refuse a primary asset of another risk scope as a target', async () => {
      const otherScopeId = uuidv7();
      await services.withOrigin(adminOrigin).organizations.createOrganizations([{ id: otherScopeId, name: 'Other scope' }]);
      const foreignAssetId = await createAsset('Elsewhere', [BusinessValueCategory_OperationsAndServices], otherScopeId);

      await expect(createRequirement({ primaryAssetIds: [foreignAssetId] })).rejects.toThrow('Access Denied');
    });
  });

  describe('linking a primary asset', () => {
    const targetNames = async (id: string) =>
      (await services.withOrigin(adminOrigin).requirements.getRequirement(id))!.primaryAssets.map((asset) => asset.name).toSorted();

    it('should add the asset to several requirements at once, leaving one already naming it as it is', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const otherId = await createAsset('Billing', [BusinessValueCategory_OperationsAndServices]);
      const first = await createRequirement({ primaryAssetIds: [otherId] });
      const second = await createRequirement({ primaryAssetIds: [assetId] });

      await services.withOrigin(adminOrigin).requirements.linkPrimaryAsset(assetId, [first, second]);

      expect(await targetNames(first)).toEqual(['Billing', 'Hosting platform']);
      expect(await targetNames(second)).toEqual(['Hosting platform']);
    });

    it('should refuse a primary asset of another risk scope', async () => {
      const otherScopeId = uuidv7();
      await services.withOrigin(adminOrigin).organizations.createOrganizations([{ id: otherScopeId, name: 'Other scope' }]);
      const foreignAssetId = await createAsset('Elsewhere', [BusinessValueCategory_OperationsAndServices], otherScopeId);
      const id = await createRequirement({ businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)] });

      await expect(services.withOrigin(adminOrigin).requirements.linkPrimaryAsset(foreignAssetId, [id])).rejects.toThrow('Access Denied');
    });

    it('should unlink the asset and keep the requirement\'s other targets', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const otherId = await createAsset('Billing', [BusinessValueCategory_OperationsAndServices]);
      const id = await createRequirement({ primaryAssetIds: [assetId, otherId] });

      await services.withOrigin(adminOrigin).requirements.unlinkPrimaryAsset(assetId, id);

      expect(await targetNames(id)).toEqual(['Billing']);
    });

    it('should refuse to unlink a requirement\'s last target', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const id = await createRequirement({ primaryAssetIds: [assetId] });

      await expect(services.withOrigin(adminOrigin).requirements.unlinkPrimaryAsset(assetId, id))
        .rejects.toMatchObject({ name: 'RequirementWithoutTargetError' });
      expect(await targetNames(id)).toEqual(['Hosting platform']);
    });

    it('should leave a requirement of another tenant untouched', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const id = await createRequirement({ primaryAssetIds: [assetId] });
      const otherTenantId = await createTenant(services, adminUserId);
      const otherOrigin: EventOrigin = { type: 'client', userId: adminUserId, tenantId: otherTenantId };

      await expect(services.withOrigin(otherOrigin).requirements.linkPrimaryAsset(assetId, [id])).rejects.toThrow('Access Denied');
      await services.withOrigin(otherOrigin).requirements.unlinkPrimaryAsset(assetId, id);

      expect(await targetNames(id)).toEqual(['Hosting platform']);
    });
  });

  describe('target check', () => {
    it('should refuse a target row naming both a primary asset and a category, or neither', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const requirementId = await createRequirement({ primaryAssetIds: [assetId] });
      const row = { tenantId, requirementId };

      await expect(db.insert(requirementTargets).values({
        ...row, id: uuidv7(), primaryAssetId: assetId, businessValueCategoryId: seeded(BusinessValueCategory_ServicesUnderCommitments),
      })).rejects.toMatchObject({ cause: { constraint: 'requirement_targets_one_target_ck' } });
      await expect(db.insert(requirementTargets).values({ ...row, id: uuidv7() }))
        .rejects.toMatchObject({ cause: { constraint: 'requirement_targets_one_target_ck' } });
    });
  });

  describe('cascades', () => {
    it('should drop the target row of a deleted primary asset and keep the requirement', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const id = await createRequirement({
        primaryAssetIds: [assetId],
        businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)],
      });

      await services.withOrigin(adminOrigin).primaryAssets.deletePrimaryAssets([assetId]);

      const requirement = await services.withOrigin(adminOrigin).requirements.getRequirement(id);
      expect(requirement!.primaryAssets).toEqual([]);
      expect(requirement!.businessValueCategories).toHaveLength(1);
    });
  });

  describe('tenant isolation', () => {
    it('should keep a requirement invisible and untouchable from another tenant', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const id = await createRequirement({ primaryAssetIds: [assetId] });
      const otherTenantId = await createTenant(services, adminUserId);
      const otherOrigin: EventOrigin = { type: 'client', userId: adminUserId, tenantId: otherTenantId };

      expect(await services.withOrigin(otherOrigin).requirements.getRequirement(id)).toBeUndefined();
      expect(await services.withOrigin(otherOrigin).requirements.getRequirements(organizationId)).toEqual([]);
      await expect(services.withOrigin(otherOrigin).requirements.updateRequirement(id, { name: 'Taken' })).rejects.toThrow('Access Denied');
      await services.withOrigin(otherOrigin).requirements.deleteRequirements([id]);

      expect((await services.withOrigin(adminOrigin).requirements.getRequirement(id))?.name).toBe('Hosting availability commitment');
    });

    it('should refuse a business resource category of another tenant', async () => {
      const otherTenantId = await createTenant(services, adminUserId);

      await expect(createRequirement({
        businessValueCategoryIds: [deriveSeedId(otherTenantId, BusinessValueCategory_ServicesUnderCommitments)],
      })).rejects.toThrow('Access Denied');
    });
  });

  describe('broken requirements', () => {
    it('should be broken by a scenario on a targeted primary asset whose outcome reaches a protected criterion', async () => {
      const assetId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      await createRequirement({ primaryAssetIds: [assetId] });

      const disruption = await createScenario(AttackOutcome_ServiceDisruption, [assetId]);
      const espionage = await createScenario(AttackOutcome_Espionage, [assetId]);

      expect(await brokenNames(disruption)).toEqual(['Hosting availability commitment']);
      expect(await brokenNames(espionage)).toEqual([]);
    });

    it('should be broken through a category by a scenario on any primary asset carrying it', async () => {
      const assetId = await createAsset('Customer portal', [BusinessValueCategory_ServicesUnderCommitments]);
      await createRequirement({ businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)] });

      expect(await brokenNames(await createScenario(AttackOutcome_ServiceDisruption, [assetId]))).toEqual(['Hosting availability commitment']);
    });

    it('should follow a new requirement and a change of targets without editing the scenario', async () => {
      const hostingId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const billingId = await createAsset('Billing', [BusinessValueCategory_OperationsAndServices]);
      const scenarioId = await createScenario(AttackOutcome_ServiceDisruption, [hostingId]);
      expect(await brokenNames(scenarioId)).toEqual([]);

      const requirementId = await createRequirement({ primaryAssetIds: [billingId] });
      expect(await brokenNames(scenarioId)).toEqual([]);

      await services.withOrigin(adminOrigin).requirements.updateRequirement(requirementId, { primaryAssetIds: [billingId, hostingId] });
      expect(await brokenNames(scenarioId)).toEqual(['Hosting availability commitment']);
    });

    it('should leave a requirement of another risk scope unbroken through a shared category', async () => {
      const otherScopeId = uuidv7();
      await services.withOrigin(adminOrigin).organizations.createOrganizations([{ id: otherScopeId, name: 'Other scope' }]);
      const assetId = await createAsset('Customer portal', [BusinessValueCategory_ServicesUnderCommitments]);
      await createRequirement({ businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)] }, otherScopeId);

      expect(await brokenNames(await createScenario(AttackOutcome_ServiceDisruption, [assetId]))).toEqual([]);
    });

    it('should list the requirements of the scope broken by at least one of its scenarios, each with those scenarios once', async () => {
      const otherScopeId = uuidv7();
      await services.withOrigin(adminOrigin).organizations.createOrganizations([{ id: otherScopeId, name: 'Other scope' }]);
      const portalId = await createAsset('Customer portal', [BusinessValueCategory_ServicesUnderCommitments]);
      const hostingId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
      const brokenId = await createRequirement({
        name: 'Broken twice',
        primaryAssetIds: [portalId],
        businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)],
      });
      await createRequirement({ name: 'Confidentiality only', protectsAvailability: false, protectsConfidentiality: true, primaryAssetIds: [hostingId] });
      await createRequirement({ name: 'Other scope', businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)] }, otherScopeId);
      const onPortal = await createScenario(AttackOutcome_ServiceDisruption, [portalId]);
      const onBoth = await createScenario(AttackOutcome_ServiceDisruption, [portalId, hostingId]);
      await createScenario(AttackOutcome_ServiceDisruption, [hostingId]);

      const broken = await services.withOrigin(adminOrigin).requirements.getBrokenRequirementsInScope(organizationId);

      expect(broken).toHaveLength(1);
      expect(broken[0].requirementId).toBe(brokenId);
      expect(broken[0].riskScenarios.map((scenario) => scenario.id).toSorted()).toEqual([onPortal, onBoth].toSorted());
      expect(await services.withOrigin(adminOrigin).requirements.getBrokenRequirementsInScope(otherScopeId)).toEqual([]);
    });

    it('should agree with the broken requirements of each scenario', async () => {
      const portalId = await createAsset('Customer portal', [BusinessValueCategory_ServicesUnderCommitments]);
      await createRequirement({ name: 'Availability', businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)] });
      await createRequirement({ name: 'Confidentiality', protectsAvailability: false, protectsConfidentiality: true, primaryAssetIds: [portalId] });
      const scenarioIds = [
        await createScenario(AttackOutcome_ServiceDisruption, [portalId]),
        await createScenario(AttackOutcome_Espionage, [portalId]),
      ];

      const scopeWide = await services.withOrigin(adminOrigin).requirements.getBrokenRequirementsInScope(organizationId);
      const fromScope = scopeWide.flatMap((row) => row.riskScenarios.map((scenario) => `${row.requirementId}:${scenario.id}`));
      const perScenario = (await Promise.all(scenarioIds.map(async (scenarioId) =>
        (await services.withOrigin(adminOrigin).requirements.getBrokenRequirements(scenarioId)).map((row) => `${row.id}:${scenarioId}`)))).flat();
      expect(fromScope.toSorted()).toEqual(perScenario.toSorted());
      expect(fromScope).toHaveLength(2);
    });

    describe('getScenarioGraphInScope', () => {
      it('should give each scenario of the scope its outcome, reached criteria, targets and broken requirements', async () => {
        const portalId = await createAsset('Customer portal', [BusinessValueCategory_ServicesUnderCommitments]);
        const hostingId = await createAsset('Hosting platform', [BusinessValueCategory_OperationsAndServices]);
        const availability = await createRequirement({ name: 'Availability', businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)] });
        await createRequirement({ name: 'Confidentiality only', protectsAvailability: false, protectsConfidentiality: true, primaryAssetIds: [hostingId] });
        const disruption = await createScenario(AttackOutcome_ServiceDisruption, [portalId, hostingId]);
        const espionage = await createScenario(AttackOutcome_Espionage, [hostingId]);

        const graph = await services.withOrigin(adminOrigin).requirements.getScenarioGraphInScope(organizationId);

        expect(graph.map((scenario) => scenario.id).toSorted()).toEqual([disruption, espionage].toSorted());
        const byId = new Map(graph.map((scenario) => [scenario.id, scenario]));
        expect(byId.get(disruption)).toMatchObject({
          attackOutcome: { id: seeded(AttackOutcome_ServiceDisruption) },
          reachedCriteria: ['availability'],
          brokenRequirementIds: [availability],
          annualLoss: null,
        });
        expect(byId.get(disruption)?.primaryAssetIds.toSorted()).toEqual([portalId, hostingId].toSorted());
        expect(byId.get(espionage)).toMatchObject({
          reachedCriteria: ['confidentiality'],
          primaryAssetIds: [hostingId],
          annualLoss: null,
        });
        expect(byId.get(espionage)?.brokenRequirementIds).toHaveLength(1);
        expect(byId.get(espionage)?.brokenRequirementIds).not.toContain(availability);
      });

      it('should leave out the scenarios of another scope', async () => {
        const otherScopeId = uuidv7();
        await services.withOrigin(adminOrigin).organizations.createOrganizations([{ id: otherScopeId, name: 'Other scope' }]);
        const portalId = await createAsset('Customer portal', [BusinessValueCategory_ServicesUnderCommitments]);
        await createScenario(AttackOutcome_ServiceDisruption, [portalId]);

        expect(await services.withOrigin(adminOrigin).requirements.getScenarioGraphInScope(otherScopeId)).toEqual([]);
      });
    });

    it('should propose the union of the matrix drivers and the broken requirements drivers, each once with its origin', async () => {
      const assetId = await createAsset('Customer portal', [BusinessValueCategory_ServicesUnderCommitments]);
      const scenarioId = await createScenario(AttackOutcome_ServiceDisruption, [assetId]);
      const before = await services.withOrigin(adminOrigin).lossDrivers.getScenarioDriverRecommendation(scenarioId);
      const matrixIds = before.recommendations.map((entry) => entry.lossDriverId);
      expect(matrixIds).toContain(seeded(LossDriver_ContractualPenalties));
      expect(matrixIds).not.toContain(seeded(LossDriver_LitigationDefense));

      const requirementId = await createRequirement({
        primaryAssetIds: [assetId],
        lossDriverIds: [seeded(LossDriver_ContractualPenalties), seeded(LossDriver_LitigationDefense)],
      });

      const after = await services.withOrigin(adminOrigin).lossDrivers.getScenarioDriverRecommendation(scenarioId);
      const ids = after.recommendations.map((entry) => entry.lossDriverId);
      expect(ids.toSorted()).toEqual([...matrixIds, seeded(LossDriver_LitigationDefense)].toSorted());
      expect(after.compatibleCellCount).toBe(before.compatibleCellCount);

      const origin = { requirementId, requirementName: 'Hosting availability commitment' };
      const penalties = after.recommendations.find((entry) => entry.lossDriverId === seeded(LossDriver_ContractualPenalties));
      expect(penalties!.viaCells.length).toBeGreaterThan(0);
      expect(penalties!.viaRequirements).toEqual([origin]);
      const litigation = after.recommendations.find((entry) => entry.lossDriverId === seeded(LossDriver_LitigationDefense));
      expect(litigation).toEqual({ lossDriverId: seeded(LossDriver_LitigationDefense), viaCells: [], viaRequirements: [origin] });
    });
  });
});
