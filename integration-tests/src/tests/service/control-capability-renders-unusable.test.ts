import type { EventOrigin } from '@app/module';
import {
  controlCapabilities,
  controlCapabilityAssessments,
  controlCapabilityEdges,
  controlCapabilityTechniqueOverrides,
  crqIndicatorsRepository,
  mitreTechniques,
  mitreTechniquesData,
  seedControlCapabilities,
} from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { seedAttackRunScenario } from '../../helpers/attack-run-scenario';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const capabilityIdOf = async (externalId: string) => (await db.select({ id: controlCapabilities.id })
  .from(controlCapabilities)
  .where(eq(controlCapabilities.externalId, externalId)))[0].id;

const techniqueIdOf = async (externalId: string) => (await db.select({ id: mitreTechniques.id })
  .from(mitreTechniques)
  .where(eq(mitreTechniques.externalId, externalId)))[0].id;

// DIT and WIFI's encryption on sniffing and interposition, recorded as blocks before the catalogue
// had the renders-unusable effect, and the post-quantum control, whose edges carry only that effect.
describe('the renders-unusable edges of the catalogue', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
  });

  it('should seed each renders-unusable edge with its duration', async () => {
    const durationsOf = async (externalId: string) => (await db
      .select({ technique: controlCapabilityEdges.techniqueExternalId, duration: controlCapabilityEdges.unusableDuration })
      .from(controlCapabilityEdges)
      .where(and(eq(controlCapabilityEdges.capabilityId, await capabilityIdOf(externalId)), eq(controlCapabilityEdges.function, 'renders_unusable'))))
      .map((edge) => `${edge.technique}:${edge.duration}`)
      .sort();

    expect(await durationsOf('WIFI')).toEqual(['T1040:classical']);
    expect(await durationsOf('DIT')).toContain('T1040:classical');
    expect(new Set((await durationsOf('DIT-PQC')).map((edge) => edge.split(':')[1]))).toEqual(new Set(['beyond_quantum_horizon']));
  });

  it('should refuse a renders-unusable edge without a duration, and a duration on a block', async () => {
    const capabilityId = await capabilityIdOf('NGFW');
    const mitreTechniqueId = await techniqueIdOf('T1003');
    const edge = { capabilityId, mitreTechniqueId, techniqueExternalId: 'T1003' };

    await expect(db.insert(controlCapabilityEdges).values({ ...edge, id: uuidv7(), function: 'renders_unusable' }))
      .rejects.toThrow();
    await expect(db.insert(controlCapabilityEdges).values({ ...edge, id: uuidv7(), function: 'prevent', unusableDuration: 'classical' }))
      .rejects.toThrow();
  });

  it('should read a classical renders-unusable edge as the block it replaces, and no post-quantum edge', async () => {
    const tls = await services.withOrigin(adminOrigin).controlCapabilities.getControlCapability(await capabilityIdOf('DIT'));
    const pqc = await services.withOrigin(adminOrigin).controlCapabilities.getControlCapability(await capabilityIdOf('DIT-PQC'));

    expect(tls!.edges.filter((edge) => edge.techniqueExternalId === 'T1040')).toEqual([
      expect.objectContaining({ function: 'prevent', source: 'catalogue', state: 'recommended' }),
    ]);
    expect(pqc!.edges).toEqual([]);
  });

  it('should list a control\'s renders-unusable edges with their duration, classical and post-quantum alike', async () => {
    const tls = await services.withOrigin(adminOrigin).controlCapabilities.getControlCapability(await capabilityIdOf('DIT'));
    const pqc = await services.withOrigin(adminOrigin).controlCapabilities.getControlCapability(await capabilityIdOf('DIT-PQC'));
    const ngfw = await services.withOrigin(adminOrigin).controlCapabilities.getControlCapability(await capabilityIdOf('NGFW'));

    expect(tls!.rendersUnusable).toContainEqual({
      techniqueId: await techniqueIdOf('T1040'),
      techniqueExternalId: 'T1040',
      techniqueName: expect.any(String),
      unusableDuration: 'classical',
    });
    expect(pqc!.rendersUnusable.length).toBeGreaterThan(0);
    expect(new Set(pqc!.rendersUnusable.map((link) => link.unusableDuration))).toEqual(new Set(['beyond_quantum_horizon']));
    expect(ngfw!.rendersUnusable).toEqual([]);
  });

  it('should give the engine DIT and WIFI on sniffing, and the post-quantum control on nothing, however strong', async () => {
    const { organizationId } = await seedAttackRunScenario(services, adminOrigin, tenantId);
    await services.withOrigin(adminOrigin).controlCapabilities.upsertAssessment(await capabilityIdOf('DIT-PQC'), 'L3', 'L3', null);
    const repertoire = mitreTechniquesData
      .filter((technique) => ['T1040', 'T1557', 'T1020', 'T1530'].includes(technique.externalId))
      .map((technique) => technique.id);
    const controls = await crqIndicatorsRepository.findAttackRunControlInputs(repositoryContextOf(db, adminOrigin), repertoire, tenantId, organizationId);
    const preventOf = (externalId: string) => controls.find((control) => control.capabilityExternalId === externalId)?.preventTechniqueExternalIds;

    expect(preventOf('DIT')).toEqual(expect.arrayContaining(['T1040', 'T1557']));
    expect(preventOf('WIFI')).toContain('T1040');
    expect(controls.find((control) => control.capabilityExternalId === 'DIT-PQC')).toBeUndefined();
  });

  it('should keep a tenant\'s DIT declaration and its removal of the block a classical edge replaced', async () => {
    const tlsId = await capabilityIdOf('DIT');
    const sniffing = await techniqueIdOf('T1040');
    await services.withOrigin(adminOrigin).controlCapabilities.upsertAssessment(tlsId, 'L2', 'L1', 'Declared before the catalogue change');
    // The block an older catalogue recorded, which the re-seed prunes.
    const formerEdgeId = uuidv7();
    await db.insert(controlCapabilityEdges).values({
      id: formerEdgeId, capabilityId: tlsId, mitreTechniqueId: sniffing, techniqueExternalId: 'T1040', function: 'prevent',
    });
    await services.withOrigin(adminOrigin).controlCapabilities.removeTechnique(tlsId, sniffing, 'prevent');

    await seedControlCapabilities(db);

    expect(await db.select().from(controlCapabilityEdges).where(eq(controlCapabilityEdges.id, formerEdgeId))).toEqual([]);
    expect(await db.select({ kind: controlCapabilityTechniqueOverrides.kind }).from(controlCapabilityTechniqueOverrides).where(and(
      eq(controlCapabilityTechniqueOverrides.tenantId, tenantId),
      eq(controlCapabilityTechniqueOverrides.capabilityId, tlsId),
    ))).toEqual([{ kind: 'removed' }]);
    expect(await db.select({ strength: controlCapabilityAssessments.strengthRung, coverage: controlCapabilityAssessments.coverageBucket })
      .from(controlCapabilityAssessments)
      .where(and(eq(controlCapabilityAssessments.tenantId, tenantId), eq(controlCapabilityAssessments.capabilityId, tlsId))))
      .toEqual([{ strength: 'L2', coverage: 'L1' }]);
    const tls = await services.withOrigin(adminOrigin).controlCapabilities.getControlCapability(tlsId);
    expect(tls!.edges.filter((edge) => edge.techniqueExternalId === 'T1040')).toEqual([
      expect.objectContaining({ function: 'prevent', source: 'catalogue', state: 'removed' }),
    ]);
  });
});
