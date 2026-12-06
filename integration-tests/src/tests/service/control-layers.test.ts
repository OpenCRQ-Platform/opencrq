import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin } from '@app/module';
import {
  budgetReviewsRepository,
  controlCapabilities,
  controlCapabilityAssessmentEvents,
  controlCapabilityAssessments,
  controlCapabilityScopeOverrides,
  crqIndicatorsRepository,
  globalSearchRepository,
  mitreTechniques,
  onboardingWizardsRepository,
  seedControlCapabilities,
  seedControlFamilyProtection,
  treatmentPlanMoves,
  treatmentPlans,
} from '@app/module';
import { and, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const FORMER_POST_QUANTUM_ROW = '0b855a55-00f4-5cd3-a34d-301763adaf28';

const capabilityIdOf = async (externalId: string) => (await db.select({ id: controlCapabilities.id })
  .from(controlCapabilities)
  .where(eq(controlCapabilities.externalId, externalId)))[0].id;

const techniqueIdOf = async (externalId: string) => (await db.select({ id: mitreTechniques.id })
  .from(mitreTechniques)
  .where(eq(mitreTechniques.externalId, externalId)))[0].id;

/** The data step of the migration splitting the post-quantum control, as a database at its previous migration runs it. */
const splitStep = (): string => {
  const migration = readFileSync(join(import.meta.dirname, '../../../../module/src/db/migrations/0033_control_layers.sql'), 'utf8');
  const step = migration.split('--> statement-breakpoint').find((statement) => statement.includes('DO $$'));
  if (step === undefined) {
    throw new Error('the split step is missing from the migration');
  }
  return step;
};

/** Puts the catalogue back as it stood before the split: one `PQC` row, no backup layer. */
const rewindToFormerControl = async () => {
  await db.delete(controlCapabilities).where(eq(controlCapabilities.externalId, 'BKP-PQC'));
  await db.update(controlCapabilities).set({ externalId: 'PQC', parentId: null }).where(eq(controlCapabilities.id, FORMER_POST_QUANTUM_ROW));
};

const assessmentOf = async (tenantId: string, capabilityId: string) => (await db
  .select({ strength: controlCapabilityAssessments.strengthRung, coverage: controlCapabilityAssessments.coverageBucket })
  .from(controlCapabilityAssessments)
  .where(and(eq(controlCapabilityAssessments.tenantId, tenantId), eq(controlCapabilityAssessments.capabilityId, capabilityId))))[0] ?? null;

describe('control layers', () => {
  let origin: EventOrigin;
  let tenantId: string;
  let organizationId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    origin = setup.origin;
    tenantId = setup.tenantId;
    organizationId = uuidv7();
    await services.withOrigin(origin).organizations.createOrganizations([{ id: organizationId, name: 'Layered scope' }]);
  });

  afterEach(async () => {
    await seedControlCapabilities(db);
    await seedControlFamilyProtection(db);
  });

  describe('the split of the post-quantum control', () => {
    const declare = async (strength: 'L0' | 'L1' | 'L2' | 'L3', coverage: 'L0' | 'L1' | 'L2' | 'L3', forTenantId = tenantId) => {
      await db.insert(controlCapabilityAssessments).values({
        id: uuidv7(), capabilityId: FORMER_POST_QUANTUM_ROW, tenantId: forTenantId, strengthRung: strength, coverageBucket: coverage,
      });
    };

    it('should carry a former L2 over as TLS-PQC L1 and BKP-PQC L2 at the same coverage, saying so once', async () => {
      await rewindToFormerControl();
      await declare('L2', 'L3');

      await db.execute(sql.raw(splitStep()));
      await seedControlCapabilities(db);

      const backupLayer = await capabilityIdOf('BKP-PQC');
      expect(await assessmentOf(tenantId, FORMER_POST_QUANTUM_ROW)).toEqual({ strength: 'L1', coverage: 'L3' });
      expect(await assessmentOf(tenantId, backupLayer)).toEqual({ strength: 'L2', coverage: 'L3' });
      const events = await db
        .select({ capabilityId: controlCapabilityAssessmentEvents.capabilityId, type: controlCapabilityAssessmentEvents.type, oldStrength: controlCapabilityAssessmentEvents.oldStrength, newStrength: controlCapabilityAssessmentEvents.newStrength })
        .from(controlCapabilityAssessmentEvents)
        .where(eq(controlCapabilityAssessmentEvents.tenantId, tenantId));
      expect(events).toEqual(expect.arrayContaining([
        { capabilityId: FORMER_POST_QUANTUM_ROW, type: 'catalogue_split', oldStrength: 'L2', newStrength: 'L1' },
        { capabilityId: backupLayer, type: 'catalogue_split', oldStrength: null, newStrength: 'L2' },
      ]));
      expect(events).toHaveLength(2);
      expect(await db.select({ externalId: controlCapabilities.externalId, parentId: controlCapabilities.parentId })
        .from(controlCapabilities).where(eq(controlCapabilities.id, FORMER_POST_QUANTUM_ROW)))
        .toEqual([{ externalId: 'TLS-PQC', parentId: await capabilityIdOf('TLS') }]);
    });

    it('should keep L0, L1 and L3 on TLS-PQC, give BKP-PQC L2 from L3 only, and run once', async () => {
      await rewindToFormerControl();
      const others = await Promise.all([0, 1].map(async () => (await createTenantWithAdmin(services)).tenantId));
      await declare('L1', 'L2');
      await declare('L3', 'L1', others[0]);
      await declare('L0', 'L0', others[1]);

      await db.execute(sql.raw(splitStep()));
      await seedControlCapabilities(db);
      await db.execute(sql.raw(splitStep()));

      const backupLayer = await capabilityIdOf('BKP-PQC');
      expect(await assessmentOf(tenantId, FORMER_POST_QUANTUM_ROW)).toEqual({ strength: 'L1', coverage: 'L2' });
      expect(await assessmentOf(tenantId, backupLayer)).toBeNull();
      expect(await assessmentOf(others[0], FORMER_POST_QUANTUM_ROW)).toEqual({ strength: 'L3', coverage: 'L1' });
      expect(await assessmentOf(others[0], backupLayer)).toEqual({ strength: 'L2', coverage: 'L1' });
      expect(await assessmentOf(others[1], FORMER_POST_QUANTUM_ROW)).toEqual({ strength: 'L0', coverage: 'L0' });
      const splitEvents = await db.select({ tenantId: controlCapabilityAssessmentEvents.tenantId })
        .from(controlCapabilityAssessmentEvents)
        .where(and(eq(controlCapabilityAssessmentEvents.type, 'catalogue_split'), eq(controlCapabilityAssessmentEvents.capabilityId, FORMER_POST_QUANTUM_ROW)));
      expect(splitEvents.map((event) => event.tenantId).sort()).toEqual([tenantId, ...others].sort());
    });

    it('should move a plan targeting the former L2 to L1, and give a scope its resolved backup layer', async () => {
      await rewindToFormerControl();
      await declare('L1', 'L2');
      const planId = uuidv7();
      await db.insert(treatmentPlans).values({ id: planId, organizationId: organizationId, name: 'Post-quantum plan' });
      await db.insert(treatmentPlanMoves).values({ id: uuidv7(), planId, capabilityId: FORMER_POST_QUANTUM_ROW, targetStrengthRung: 'L2', targetCoverageBucket: 'L3' });
      await db.insert(controlCapabilityScopeOverrides).values({ id: uuidv7(), organizationId: organizationId, capabilityId: FORMER_POST_QUANTUM_ROW, strengthRung: 'L3', coverageBucket: null });

      await db.execute(sql.raw(splitStep()));
      await seedControlCapabilities(db);

      expect(await db.select({ strength: treatmentPlanMoves.targetStrengthRung, coverage: treatmentPlanMoves.targetCoverageBucket })
        .from(treatmentPlanMoves).where(eq(treatmentPlanMoves.planId, planId))).toEqual([{ strength: 'L1', coverage: 'L3' }]);
      expect(await db.select({ strength: controlCapabilityScopeOverrides.strengthRung, coverage: controlCapabilityScopeOverrides.coverageBucket })
        .from(controlCapabilityScopeOverrides)
        .where(eq(controlCapabilityScopeOverrides.capabilityId, await capabilityIdOf('BKP-PQC'))))
        .toEqual([{ strength: 'L2', coverage: 'L2' }]);
    });

    it('should do nothing on a database the catalogue seeded after the split', async () => {
      await declare('L2', 'L2');

      await db.execute(sql.raw(splitStep()));

      expect(await assessmentOf(tenantId, FORMER_POST_QUANTUM_ROW)).toEqual({ strength: 'L2', coverage: 'L2' });
      expect(await db.select().from(controlCapabilityAssessmentEvents)).toEqual([]);
    });
  });

  it('should refuse a layer of a layer', async () => {
    await expect(db.update(controlCapabilities).set({ parentId: FORMER_POST_QUANTUM_ROW }).where(eq(controlCapabilities.externalId, 'BKP-PQC')))
      .rejects.toThrow();
    await expect(db.update(controlCapabilities).set({ parentId: await capabilityIdOf('BKP') }).where(eq(controlCapabilities.externalId, 'TLS')))
      .rejects.toThrow();
  });

  it('should list a control with its layers and their links only the harvest reads, and a layer with its parent', async () => {
    const tlsId = await capabilityIdOf('TLS');
    const tls = await services.withOrigin(origin).controlCapabilities.getControlCapability(tlsId);
    const layer = await services.withOrigin(origin).controlCapabilities.getControlCapability(FORMER_POST_QUANTUM_ROW);

    expect(tls!.parentId).toBeNull();
    expect(tls!.layers).toEqual([{ id: FORMER_POST_QUANTUM_ROW, externalId: 'TLS-PQC', name: 'Post-Quantum Key Exchange' }]);
    expect(tls!.layerLinks.map((link) => link.techniqueExternalId)).toEqual(expect.arrayContaining(['T1040', 'T1557', 'T1020.001']));
    expect(new Set(tls!.layerLinks.map((link) => link.layerExternalId))).toEqual(new Set(['TLS-PQC']));
    expect(layer!.parent).toEqual({ id: tlsId, externalId: 'TLS', name: tls!.name });
    expect(layer!.edges).toEqual([]);
  });

  it('should refuse the removal of a layer link, which only the harvest reads', async () => {
    await expect(services.withOrigin(origin).controlCapabilities.removeTechnique(FORMER_POST_QUANTUM_ROW, await techniqueIdOf('T1040'), 'prevent'))
      .rejects.toThrow('Not Found');
  });

  it('should count controls without their layers, and name a layer hit with its parent', async () => {
    const catalogue = await services.withOrigin(origin).controlCapabilities.getControlCapabilities();
    const counts = await onboardingWizardsRepository.countCapabilityAssessments(repositoryContextOf(db, origin), organizationId);
    const hits = await globalSearchRepository.findControlCapabilities(repositoryContextOf(db, origin), 'Post-Quantum', 10);

    expect(catalogue.filter((capability) => capability.parentId !== null).map((capability) => capability.externalId).sort()).toEqual(['BKP-PQC', 'TLS-PQC']);
    expect(counts?.total).toBe(catalogue.length - 2);
    expect(hits).toEqual(expect.arrayContaining([expect.objectContaining({ externalId: 'TLS-PQC', parentId: await capabilityIdOf('TLS') })]));
  });

  it('should name a layer with its control where it stands beside other controls', async () => {
    const postures = await crqIndicatorsRepository.findCapabilityPosturesByExternalIds(repositoryContextOf(db, origin), ['TLS-PQC', 'TLS'], tenantId, organizationId);

    expect(postures.map((posture) => posture.name).sort()).toEqual(['Internal Traffic Encryption', 'TLS · Post-Quantum Key Exchange']);
    const reviewed = await budgetReviewsRepository.findCapabilities(repositoryContextOf(db, origin), [FORMER_POST_QUANTUM_ROW, await capabilityIdOf('BKP-PQC')]);
    expect(reviewed.map((capability) => capability.name).sort()).toEqual(['BKP · Post-Quantum Backup Key Protection', 'TLS · Post-Quantum Key Exchange']);
  });

  it('should leave layers out of the resolved posture counts only by their parent', async () => {
    const postures = await services.withOrigin(origin).controlCapabilities.getResolvedPosture(null);

    expect(postures.find((posture) => posture.capabilityId === FORMER_POST_QUANTUM_ROW)?.parentId).toBe(await capabilityIdOf('TLS'));
    expect(postures.filter((posture) => posture.parentId === null)).toHaveLength(postures.length - 2);
  });
});
