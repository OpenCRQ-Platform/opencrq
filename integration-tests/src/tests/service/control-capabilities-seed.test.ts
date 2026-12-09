import {
  controlCapabilities,
  controlCapabilityAssessments,
  controlCapabilityCrosswalk,
  controlCapabilityEdges,
  controlCapabilityStrengthRungLabels,
  controlCapabilityTechniqueOverrides,
  mitreTechniques,
  readEdgeFunction,
  seedControlCapabilities,
} from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

// The defensive-capability catalogue is platform reference data seeded once at
// global setup. These assertions pin the identity platform seed (external id IDP).
// What the engines read a link as, with renders-unusable kept apart as the catalogue recorded it before effects.
const readAs = (edge: typeof controlCapabilityEdges.$inferSelect): string | null =>
  (edge.effect === 'renders_unusable' ? 'renders_unusable' : readEdgeFunction(edge.effect, edge.unusableDuration));
const readTriples = (edges: Array<typeof controlCapabilityEdges.$inferSelect>): Array<string> => [...new Set(edges.flatMap((edge) => {
  const read = readAs(edge);
  return read === null ? [] : [`${edge.capabilityId}|${edge.mitreTechniqueId}|${read}`];
}))];

describe('Control capability catalogue seed', () => {
  const getCapability = async () => {
    const [cap] = await db
      .select()
      .from(controlCapabilities)
      .where(eq(controlCapabilities.externalId, 'IDP'));
    return cap;
  };

  it('seeds IDP with the expected metadata', async () => {
    const cap = await getCapability();
    expect(cap).toBeTruthy();
    expect(cap.name).toBe('Identity Platform (IdP, SSO, MFA, Conditional Access)');
    expect(cap.domain).toBe('identities');
  });

  it('seeds the L0-L3 strength rungs', async () => {
    const cap = await getCapability();
    const rungs = await db.select().from(controlCapabilityStrengthRungLabels).where(eq(controlCapabilityStrengthRungLabels.capabilityId, cap.id));
    expect(rungs.map((r) => r.rung).sort()).toEqual(['L0', 'L1', 'L2', 'L3']);
    expect(rungs.every((r) => r.label.length > 0)).toBe(true);
  });

  it('seeds 217 resolved susceptibility edges', async () => {
    const cap = await getCapability();
    const edges = await db.select().from(controlCapabilityEdges).where(eq(controlCapabilityEdges.capabilityId, cap.id));
    expect(readTriples(edges)).toHaveLength(217);
    expect(readTriples(edges).filter((key) => key.endsWith('|prevent'))).toHaveLength(30);
    expect(edges.every((e) => e.mitreTechniqueId !== null)).toBe(true);
  });

  // The defense catalogue links a device to a technique by block, detect, renders unusable, evict or
  // repair; evict and repair have no counterpart here.
  it('seeds the block, detect and renders-unusable edges with no duplicate edge', async () => {
    const edges = await db.select().from(controlCapabilityEdges);
    expect(edges).toHaveLength(11090);
    const triples = readTriples(edges);
    expect(triples).toHaveLength(9600);

    const byFunction = triples.reduce<Record<string, number>>((acc, key) => {
      const read = key.split('|')[2];
      return { ...acc, [read]: (acc[read] ?? 0) + 1 };
    }, {});
    expect(byFunction).toEqual({ prevent: 1311, detect: 8271, renders_unusable: 18 });
    expect(edges.filter((edge) => readAs(edge) === null).map((edge) => edge.effect).sort())
      .toEqual(expect.arrayContaining(['evicts', 'recovers']));

    const keys = edges.map((e) => `${e.capabilityId}|${e.mitreTechniqueId}|${e.effect}`);
    expect(new Set(keys).size).toBe(edges.length);
  });

  // Pinned as a list, not a count: which mobile pairs leave the catalogue gap hangs on these edges.
  it('seeds the UEM edges the mobile reach rests on', async () => {
    const [uem] = await db.select().from(controlCapabilities).where(eq(controlCapabilities.externalId, 'UEM'));
    const edges = await db.select().from(controlCapabilityEdges).where(eq(controlCapabilityEdges.capabilityId, uem.id));
    expect([...new Set(edges.flatMap((edge) => {
      const read = readAs(edge);
      return read === null ? [] : [`${edge.techniqueExternalId}:${read}`];
    }))].sort()).toEqual([
      'T1005:prevent', 'T1011.001:detect', 'T1011:detect', 'T1056.001:detect', 'T1056:detect', 'T1090.003:detect',
      'T1090:detect', 'T1176.001:prevent', 'T1176:prevent', 'T1195.003:detect', 'T1195:detect', 'T1204.002:prevent',
      'T1204:prevent', 'T1495:detect', 'T1496.001:detect', 'T1496.002:detect', 'T1496.003:detect', 'T1496.004:detect',
      'T1496:detect', 'T1498.001:detect', 'T1498.002:detect', 'T1498:detect', 'T1499.001:detect', 'T1499.002:detect',
      'T1499.003:detect', 'T1499.004:detect', 'T1499:detect', 'T1529:detect', 'T1539:prevent', 'T1542.001:detect',
      'T1542.002:detect', 'T1542.003:detect', 'T1542.004:detect', 'T1542.005:detect', 'T1542:detect', 'T1548.006:detect',
      'T1548:detect', 'T1552.001:prevent', 'T1552:prevent', 'T1564.005:detect', 'T1564:detect', 'T1685.001:detect',
      'T1685.002:detect', 'T1685.003:detect', 'T1685.004:detect', 'T1685.005:detect', 'T1685.006:detect', 'T1685.007:detect', 'T1685:detect',
    ]);
  });

  it('seeds the compliance crosswalk (ids only)', async () => {
    const cap = await getCapability();
    const crosswalk = await db.select().from(controlCapabilityCrosswalk).where(eq(controlCapabilityCrosswalk.capabilityId, cap.id));
    expect(crosswalk).toHaveLength(50);
    const attackMitigations = crosswalk.filter((c) => c.framework === 'attack_mitigations');
    expect(attackMitigations.map((c) => c.externalId).sort()).toEqual(['M1017', 'M1018', 'M1032', 'M1036', 'M1047', 'M1054']);
    expect(new Set(crosswalk.map((c) => c.framework))).toEqual(new Set(['attack_mitigations', 'csf_2_0', 'd3fend', 'nist_800_53']));
  });

  // On a tenant of its own: a file run earlier on the same worker may have declared IDP on its tenant.
  it('does not pre-seed any tenant assessment, so every control starts never declared', async () => {
    await truncateAllTables(db);
    const { tenantId } = await createTenantWithAdmin(createTestServices(db));
    const cap = await getCapability();
    const assessments = await db
      .select()
      .from(controlCapabilityAssessments)
      .where(and(
        eq(controlCapabilityAssessments.capabilityId, cap.id),
        eq(controlCapabilityAssessments.tenantId, tenantId),
      ));
    expect(assessments).toHaveLength(0);
  });
});

// What an older catalogue left behind: the re-seed removes it, and restores what it rewrote.
describe('Control capability catalogue re-seed', () => {
  const idOf = async (externalId: string) => (await db.select({ id: controlCapabilities.id })
    .from(controlCapabilities)
    .where(eq(controlCapabilities.externalId, externalId)))[0].id;
  const techniqueIdOf = async (externalId: string) => (await db.select({ id: mitreTechniques.id })
    .from(mitreTechniques)
    .where(eq(mitreTechniques.externalId, externalId)))[0].id;

  it('should prune the edges, crosswalk rows and rung labels the catalogue no longer carries', async () => {
    const ngfwId = await idOf('NGFW');
    const [fim] = await db.select().from(controlCapabilities).where(eq(controlCapabilities.externalId, 'FIM'));
    const formerId = uuidv7();
    const edgeId = uuidv7();
    const crosswalkId = uuidv7();
    await db.insert(controlCapabilityEdges).values({
      id: edgeId, capabilityId: ngfwId, mitreTechniqueId: await techniqueIdOf('T1003'), techniqueExternalId: 'T1003', effect: 'resists',
    });
    await db.insert(controlCapabilityCrosswalk).values({ id: crosswalkId, capabilityId: ngfwId, framework: 'iso_27001', externalId: 'A.5.15' });
    // Every catalogue control describes all four rungs, so a stale label sits on a control the catalogue lacks.
    await db.insert(controlCapabilities).values({ ...fim, id: formerId, externalId: 'FORMER', position: 99 });
    // The catalogue tables survive truncateAllTables: the next file in this worker would list this control.
    try {
      await db.insert(controlCapabilityStrengthRungLabels).values({ capabilityId: formerId, rung: 'L1', label: 'An older catalogue rung' });

      await seedControlCapabilities(db);

      expect(await db.select().from(controlCapabilityEdges).where(eq(controlCapabilityEdges.id, edgeId))).toEqual([]);
      expect(await db.select().from(controlCapabilityCrosswalk).where(eq(controlCapabilityCrosswalk.id, crosswalkId))).toEqual([]);
      expect(await db.select().from(controlCapabilityStrengthRungLabels).where(eq(controlCapabilityStrengthRungLabels.capabilityId, formerId))).toEqual([]);
      expect(await db.select({ id: controlCapabilityEdges.id }).from(controlCapabilityEdges)).toHaveLength(11090);
    } finally {
      await db.delete(controlCapabilities).where(eq(controlCapabilities.id, formerId));
    }
  });

  it('should restore a rung label rewritten under it', async () => {
    const fimId = await idOf('FIM');
    const labelOf = async () => (await db.select({ label: controlCapabilityStrengthRungLabels.label })
      .from(controlCapabilityStrengthRungLabels)
      .where(and(eq(controlCapabilityStrengthRungLabels.capabilityId, fimId), eq(controlCapabilityStrengthRungLabels.rung, 'L1'))))[0].label;
    const catalogueLabel = await labelOf();
    await db.update(controlCapabilityStrengthRungLabels).set({ label: 'An older catalogue rung' })
      .where(and(eq(controlCapabilityStrengthRungLabels.capabilityId, fimId), eq(controlCapabilityStrengthRungLabels.rung, 'L1')));

    await seedControlCapabilities(db);

    expect(await labelOf()).toBe(catalogueLabel);
  });

  it('should give a crosswalk row the catalogue keeps under another id the catalogue\'s id', async () => {
    const [kept] = await db.select().from(controlCapabilityCrosswalk)
      .where(eq(controlCapabilityCrosswalk.capabilityId, await idOf('NGFW'))).limit(1);
    const predecessorId = uuidv7();
    await db.update(controlCapabilityCrosswalk).set({ id: predecessorId }).where(eq(controlCapabilityCrosswalk.id, kept.id));

    await seedControlCapabilities(db);

    const rows = await db.select({ id: controlCapabilityCrosswalk.id }).from(controlCapabilityCrosswalk).where(and(
      eq(controlCapabilityCrosswalk.capabilityId, kept.capabilityId),
      eq(controlCapabilityCrosswalk.framework, kept.framework),
      eq(controlCapabilityCrosswalk.externalId, kept.externalId),
    ));
    expect(rows).toEqual([{ id: kept.id }]);
  });

  it('should drop a removal of an effect the control does not link the technique with, and keep the other overrides', async () => {
    await truncateAllTables(db);
    const { tenantId } = await createTenantWithAdmin(createTestServices(db));
    const ngfwId = await idOf('NGFW');
    const unlinked = await techniqueIdOf('T1003');
    const linked = await techniqueIdOf('T1018');
    const override = (mitreTechniqueId: string, kind: 'added' | 'removed', effect: 'resists' | 'contains' | 'recognizes') => ({
      id: uuidv7(), tenantId, capabilityId: ngfwId, mitreTechniqueId, kind, effect,
    });
    const detectedOnly = await techniqueIdOf('T1001');
    // NGFW contains T1018 and collects its traces, and only collects those of T1001.
    const stale = [override(unlinked, 'removed', 'resists'), override(detectedOnly, 'removed', 'resists'), override(linked, 'removed', 'resists')];
    const kept = [override(unlinked, 'added', 'recognizes'), override(linked, 'removed', 'contains')];
    await db.insert(controlCapabilityTechniqueOverrides).values([...stale, ...kept]);

    await seedControlCapabilities(db);

    const remaining = await db.select({ id: controlCapabilityTechniqueOverrides.id })
      .from(controlCapabilityTechniqueOverrides)
      .where(eq(controlCapabilityTechniqueOverrides.tenantId, tenantId));
    expect(remaining.map((row) => row.id).sort()).toEqual(kept.map((row) => row.id).sort());
  });
  // The migration to effects writes a removal of every effect reading the function a removal named, and
  // leaves this seed to keep those the catalogue links: SWG blocks access to drive-by compromise and resists it.
  it('should keep a removal from prevention saved before effects removing the whole prevention, detection untouched', async () => {
    await truncateAllTables(db);
    const { tenantId, origin } = await createTenantWithAdmin(createTestServices(db));
    const swgId = await idOf('SWG');
    const driveBy = await techniqueIdOf('T1189');
    const migrated = (['removes_flaw', 'blocks_access', 'resists', 'contains', 'renders_unusable'] as const).map((effect) => ({
      id: uuidv7(), tenantId, capabilityId: swgId, mitreTechniqueId: driveBy, kind: 'removed' as const, effect,
    }));
    await db.insert(controlCapabilityTechniqueOverrides).values(migrated);

    await seedControlCapabilities(db);

    const remaining = await db.select({ effect: controlCapabilityTechniqueOverrides.effect })
      .from(controlCapabilityTechniqueOverrides)
      .where(eq(controlCapabilityTechniqueOverrides.tenantId, tenantId));
    expect(remaining.map((row) => row.effect).sort()).toEqual(['blocks_access', 'resists']);
    const swg = await createTestServices(db).withOrigin(origin).controlCapabilities.getControlCapability(swgId);
    const onDriveBy = swg!.edges.filter((edge) => edge.techniqueId === driveBy);
    expect(onDriveBy.map((edge) => [edge.function, edge.state]).sort()).toEqual([['detect', 'recommended'], ['prevent', 'removed']]);
  });
  it('should keep a removal through a catalogue that relinks its effect, onto the effect now read as its function', async () => {
    await truncateAllTables(db);
    const { tenantId, origin } = await createTenantWithAdmin(createTestServices(db));
    const ngfwId = await idOf('NGFW');
    const exploit = await techniqueIdOf('T1190');
    // NGFW once resisted T1190 and now blocks access to it, collecting its traces as well.
    await db.insert(controlCapabilityTechniqueOverrides).values({
      id: uuidv7(), tenantId, capabilityId: ngfwId, mitreTechniqueId: exploit, kind: 'removed', effect: 'resists',
    });

    await seedControlCapabilities(db);

    const remaining = await db.select({ kind: controlCapabilityTechniqueOverrides.kind, effect: controlCapabilityTechniqueOverrides.effect })
      .from(controlCapabilityTechniqueOverrides)
      .where(eq(controlCapabilityTechniqueOverrides.tenantId, tenantId));
    expect(remaining).toEqual([{ kind: 'removed', effect: 'blocks_access' }]);
    const ngfw = await createTestServices(db).withOrigin(origin).controlCapabilities.getControlCapability(ngfwId);
    expect(ngfw!.edges.filter((edge) => edge.techniqueId === exploit).map((edge) => [edge.function, edge.state]).sort())
      .toEqual([['detect', 'recommended'], ['prevent', 'removed']]);
  });
});
