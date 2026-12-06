import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  controlCapabilities,
  controlCapabilityAssessmentEvents,
  controlCapabilityAssessments,
  controlCapabilityScopeOverrides,
  seedControlCapabilities,
  seedControlFamilyProtection,
  treatmentPlanMoves,
  treatmentPlans,
} from '@app/module';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const TRANSIT = 'efa2cc03-c241-5be0-ba6a-cd5ed0901c5a';
const TRANSIT_LAYER = '0b855a55-00f4-5cd3-a34d-301763adaf28';
const REST = 'e5cb2cc4-9c83-56fc-9182-3f47ec395d10';
const REST_LAYER = 'e5105f09-9e74-540a-a6c5-a63e8de1c438';

/** The data step of the migration renaming the encryption controls, as a database at its previous migration runs it. */
const renameStep = (): string => {
  const migration = readFileSync(join(import.meta.dirname, '../../../../module/src/db/migrations/0040_encryption_controls.sql'), 'utf8');
  const step = migration.split('--> statement-breakpoint').find((statement) => statement.includes('DO $$'));
  if (step === undefined) {
    throw new Error('the rename step is missing from the migration');
  }
  return step;
};

/** Puts the catalogue back as catalogue 9.2.6 left it: TLS and KMS, the backup key protection a layer of BKP. */
const rewindToFormerControls = async () => {
  const backup = (await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'BKP')))[0].id;
  await db.update(controlCapabilities).set({ externalId: 'TLS', name: 'Internal Traffic Encryption' }).where(eq(controlCapabilities.id, TRANSIT));
  await db.update(controlCapabilities).set({ externalId: 'TLS-PQC' }).where(eq(controlCapabilities.id, TRANSIT_LAYER));
  await db.update(controlCapabilities).set({ externalId: 'KMS', name: 'Encryption at Rest and Key Management' }).where(eq(controlCapabilities.id, REST));
  await db.update(controlCapabilities).set({ externalId: 'BKP-PQC', name: 'Post-Quantum Backup Key Protection', parentId: backup }).where(eq(controlCapabilities.id, REST_LAYER));
};

const rowsOf = async () => db
  .select({ id: controlCapabilities.id, externalId: controlCapabilities.externalId, parentId: controlCapabilities.parentId })
  .from(controlCapabilities)
  .where(inArray(controlCapabilities.id, [TRANSIT, TRANSIT_LAYER, REST, REST_LAYER]))
  .orderBy(controlCapabilities.externalId);

const assessmentOf = async (tenantId: string, capabilityId: string) => (await db
  .select({ strength: controlCapabilityAssessments.strengthRung, coverage: controlCapabilityAssessments.coverageBucket })
  .from(controlCapabilityAssessments)
  .where(and(eq(controlCapabilityAssessments.tenantId, tenantId), eq(controlCapabilityAssessments.capabilityId, capabilityId))))[0] ?? null;

describe('the encryption controls renaming', () => {
  let tenantId: string;

  const declare = async (capabilityId: string, strength: 'L0' | 'L1' | 'L2' | 'L3', coverage: 'L0' | 'L1' | 'L2' | 'L3', forTenantId = tenantId) => {
    await db.insert(controlCapabilityAssessments).values({ id: uuidv7(), capabilityId, tenantId: forTenantId, strengthRung: strength, coverageBucket: coverage });
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    tenantId = (await createTenantWithAdmin(services)).tenantId;
  });

  afterEach(async () => {
    await seedControlCapabilities(db);
    await seedControlFamilyProtection(db);
  });

  it('should rename the four rows in place and move the backup key protection under DAR', async () => {
    await rewindToFormerControls();

    await db.execute(sql.raw(renameStep()));

    expect(await rowsOf()).toEqual([
      { id: REST, externalId: 'DAR', parentId: null },
      { id: REST_LAYER, externalId: 'DAR-PQC', parentId: REST },
      { id: TRANSIT, externalId: 'DIT', parentId: null },
      { id: TRANSIT_LAYER, externalId: 'DIT-PQC', parentId: TRANSIT },
    ]);
  });

  it('should carry every declaration over unchanged, and say so once on DAR-PQC for each tenant that declared it', async () => {
    await rewindToFormerControls();
    const other = (await createTenantWithAdmin(services)).tenantId;
    await declare(TRANSIT, 'L2', 'L3');
    await declare(TRANSIT_LAYER, 'L1', 'L2');
    await declare(REST, 'L2', 'L1');
    await declare(REST_LAYER, 'L2', 'L1');
    await declare(TRANSIT, 'L1', 'L1', other);

    await db.execute(sql.raw(renameStep()));
    await seedControlCapabilities(db);
    await db.execute(sql.raw(renameStep()));

    expect(await assessmentOf(tenantId, TRANSIT)).toEqual({ strength: 'L2', coverage: 'L3' });
    expect(await assessmentOf(tenantId, TRANSIT_LAYER)).toEqual({ strength: 'L1', coverage: 'L2' });
    expect(await assessmentOf(tenantId, REST)).toEqual({ strength: 'L2', coverage: 'L1' });
    expect(await assessmentOf(tenantId, REST_LAYER)).toEqual({ strength: 'L2', coverage: 'L1' });
    expect(await assessmentOf(other, TRANSIT)).toEqual({ strength: 'L1', coverage: 'L1' });
    expect(await db
      .select({
        tenantId: controlCapabilityAssessmentEvents.tenantId,
        capabilityId: controlCapabilityAssessmentEvents.capabilityId,
        type: controlCapabilityAssessmentEvents.type,
        oldStrength: controlCapabilityAssessmentEvents.oldStrength,
        newStrength: controlCapabilityAssessmentEvents.newStrength,
        oldCoverage: controlCapabilityAssessmentEvents.oldCoverage,
        newCoverage: controlCapabilityAssessmentEvents.newCoverage,
      })
      .from(controlCapabilityAssessmentEvents))
      .toEqual([{ tenantId, capabilityId: REST_LAYER, type: 'catalogue_move', oldStrength: 'L2', newStrength: 'L2', oldCoverage: 'L1', newCoverage: 'L1' }]);
  });

  it('should keep the scope overrides and plan moves on their rows', async () => {
    await rewindToFormerControls();
    const organizationId = uuidv7();
    const { origin } = await createTenantWithAdmin(services);
    await services.withOrigin(origin).organizations.createOrganizations([{ id: organizationId, name: 'Encrypted scope' }]);
    const planId = uuidv7();
    await db.insert(treatmentPlans).values({ id: planId, organizationId, name: 'Encryption plan' });
    await db.insert(treatmentPlanMoves).values({ id: uuidv7(), planId, capabilityId: REST_LAYER, targetStrengthRung: 'L3', targetCoverageBucket: 'L2' });
    await db.insert(controlCapabilityScopeOverrides).values({ id: uuidv7(), organizationId, capabilityId: TRANSIT, strengthRung: 'L3', coverageBucket: null });

    await db.execute(sql.raw(renameStep()));

    expect(await db.select({ capabilityId: treatmentPlanMoves.capabilityId, strength: treatmentPlanMoves.targetStrengthRung })
      .from(treatmentPlanMoves).where(eq(treatmentPlanMoves.planId, planId))).toEqual([{ capabilityId: REST_LAYER, strength: 'L3' }]);
    expect(await db.select({ capabilityId: controlCapabilityScopeOverrides.capabilityId, strength: controlCapabilityScopeOverrides.strengthRung })
      .from(controlCapabilityScopeOverrides).where(eq(controlCapabilityScopeOverrides.organizationId, organizationId)))
      .toEqual([{ capabilityId: TRANSIT, strength: 'L3' }]);
  });

  it('should do nothing on a database the catalogue seeded after the renaming', async () => {
    await declare(REST_LAYER, 'L2', 'L2');

    await db.execute(sql.raw(renameStep()));

    expect(await db.select().from(controlCapabilityAssessmentEvents)).toEqual([]);
    expect((await rowsOf()).map((row) => row.externalId)).toEqual(['DAR', 'DAR-PQC', 'DIT', 'DIT-PQC']);
  });
});
