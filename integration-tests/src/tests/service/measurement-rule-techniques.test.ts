import type { EventOrigin, MisconfigurationDefectKind } from '@app/module';
import { assetEvidence, assetEvidenceSources, controlCapabilities, MeasurementRuleRefusedError } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { legacyRuleInput } from '../../helpers/mapping-rules';

const services = createTestServices(db);

const capabilityIdOf = async (externalId: string): Promise<string> =>
  (await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, externalId)))[0].id;

/** A rule's techniques as `T1557 prevent`, sorted. */
const pairs = (techniques: ReadonlyArray<{ techniqueExternalId: string, function: string }>) =>
  techniques.map((technique) => `${technique.techniqueExternalId} ${technique.function}`).sort();

describe('the techniques a misconfiguration rule says its defect opens', () => {
  let origin: EventOrigin;
  let tenantId: string;
  let connectorId: string;

  const scoped = (as: EventOrigin = origin) => services.withOrigin(as).controlPoints;

  /** Each rule as its first control, which is its only one for every rule read here. */
  const listFlat = async (as: EventOrigin = origin) => (await scoped(as).listMeasurementRulesWithMatches())
    .map((rule) => ({ ...rule.controls[0], id: rule.id, name: rule.name, enabled: rule.enabled, isDefault: rule.isDefault }));

  const defaultRule = async (kind: MisconfigurationDefectKind) =>
    (await listFlat()).find((rule) => rule.isDefault && rule.misconfigurationKind === kind)!;

  const ruleInput = (rule: Awaited<ReturnType<typeof defaultRule>>, techniques: Array<{ techniqueExternalId: string, function: 'prevent' | 'detect' | 'renders_unusable' }>) => ({
    name: rule.name,
    capabilityId: rule.capabilityId,
    enabled: rule.enabled,
    check: 'tls-pqc' as const,
    kind: rule.misconfigurationKind!,
    techniques,
  });

  const createAsset = async (as: EventOrigin = origin): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(as).supportingAssets.createSupportingAsset({
      id, name: `asset-${id}`, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'web_application',
    });
    return id;
  };

  const misconfiguration = async (
    supportingAssetId: string,
    kind: MisconfigurationDefectKind,
    { state = 'applicable', port = 443, tenant = tenantId }: { state?: 'applicable' | 'dismissed', port?: number, tenant?: string } = {},
  ): Promise<string> => {
    const id = uuidv7();
    await db.insert(assetEvidence).values({
      id, tenantId: tenant, supportingAssetId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: kind, misconfigurationPort: port, currentState: state,
    });
    if (tenant === tenantId) {
      await db.insert(assetEvidenceSources).values({ source: 'openaev', id: uuidv7(), tenantId, assetEvidenceId: id, connectorId, sourceFindingId: `finding-${id}`, evaluatedAt: new Date() });
    }
    return id;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    origin = setup.origin;
    tenantId = setup.tenantId;
    const serviceAccountId = uuidv7();
    await services.withOrigin(origin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(origin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await services.withOrigin(origin).integrationSettings.getConnectorId('openaev'))!;
  });

  it('gives a new tenant the default techniques on its default rules', async () => {
    const rules = await listFlat();
    const byKind = Object.fromEntries(rules.filter((rule) => rule.type === 'misconfiguration').map((rule) => [rule.misconfigurationKind, pairs(rule.techniques)]));

    expect(byKind).toEqual({
      legacy_protocol: ['T1557 prevent'],
      weak_certificate: ['T1557 prevent'],
      no_hybrid_key_exchange: ['T1020.001 renders_unusable', 'T1040 renders_unusable', 'T1557 renders_unusable'],
      no_tls13: ['T1040 renders_unusable', 'T1557 renders_unusable'],
    });
  });

  it('lists what a rule may name: the catalogue edges of its control, one per technique and function', async () => {
    const edges = await scoped().getCapabilityTechniques(await capabilityIdOf('DIT-PQC'));

    expect(edges.map((edge) => `${edge.techniqueExternalId} ${edge.function}`)).toContain('T1020.001 renders_unusable');
    expect(edges.every((edge) => edge.function === 'renders_unusable' && edge.name.length > 0)).toBe(true);
  });

  it('lets a built-in rule change its techniques and its switch only', async () => {
    const rule = await defaultRule('legacy_protocol');
    await scoped().updateMappingRule(rule.id, legacyRuleInput({
      ...ruleInput(rule, [{ techniqueExternalId: 'T1557', function: 'prevent' }, { techniqueExternalId: 'T1040', function: 'renders_unusable' }]),
      name: 'Renamed',
      enabled: false,
    }));

    const updated = await defaultRule('legacy_protocol');
    expect(updated).toMatchObject({ name: rule.name, enabled: false, capabilityId: rule.capabilityId });
    expect(pairs(updated.techniques)).toEqual(['T1040 renders_unusable', 'T1557 prevent']);
  });

  it('refuses a technique its control or layer does not act on', async () => {
    const rule = await defaultRule('no_hybrid_key_exchange');

    await expect(scoped().updateMappingRule(rule.id, legacyRuleInput(ruleInput(rule, [{ techniqueExternalId: 'T1557', function: 'prevent' }]))))
      .rejects.toBeInstanceOf(MeasurementRuleRefusedError);
    expect(pairs((await defaultRule('no_hybrid_key_exchange')).techniques)).toHaveLength(3);
  });

  it('lets a rule name no technique, and a tenant rule name its own on the control it chose', async () => {
    const rule = await defaultRule('no_tls13');
    await scoped().updateMappingRule(rule.id, legacyRuleInput(ruleInput(rule, [])));
    const { id } = await scoped().createMappingRule(legacyRuleInput({
      name: 'Ours: no TLS 1.3 on DIT', capabilityId: await capabilityIdOf('DIT'), enabled: true, check: 'tls-pqc', kind: 'no_tls13',
      techniques: [{ techniqueExternalId: 'T1600', function: 'prevent' }],
    }));

    const rules = await listFlat();
    expect(rules.find((candidate) => candidate.id === rule.id)?.techniques).toEqual([]);
    expect(pairs(rules.find((candidate) => candidate.id === id)!.techniques)).toEqual(['T1600 prevent']);
  });

  it('reads on an asset the techniques its applicable misconfigurations open, through the enabled rules only', async () => {
    const assetId = await createAsset();
    const legacy = await misconfiguration(assetId, 'legacy_protocol');
    const hybrid = await misconfiguration(assetId, 'no_hybrid_key_exchange');
    await misconfiguration(assetId, 'weak_certificate', { state: 'dismissed' });
    await scoped().setMeasurementRuleEnabled((await defaultRule('no_tls13')).id, false);
    await misconfiguration(assetId, 'no_tls13');

    const rows = await scoped().getAssetMisconfigurationTechniques(assetId);

    expect(rows.map((row) => `${row.techniqueExternalId} ${row.function} ${row.kind}`)).toEqual([
      'T1020.001 renders_unusable no_hybrid_key_exchange',
      'T1040 renders_unusable no_hybrid_key_exchange',
      'T1557 prevent legacy_protocol',
      'T1557 renders_unusable no_hybrid_key_exchange',
    ]);
    expect(rows.find((row) => row.evidenceId === legacy)).toMatchObject({ port: 443, check: 'tls-pqc', sources: ['openaev'] });
    expect(new Set(rows.map((row) => row.evidenceId))).toEqual(new Set([legacy, hybrid]));
  });

  it('reads a check found on two ports once, on the one finding holding both', async () => {
    const assetId = await createAsset();
    const legacy = await misconfiguration(assetId, 'legacy_protocol');
    await db.insert(assetEvidenceSources).values({
      source: 'openaev', id: uuidv7(), tenantId, assetEvidenceId: legacy, connectorId, sourceFindingId: `finding-${legacy}:8443`, locationPort: 8443, evaluatedAt: new Date(),
    });

    const rows = await scoped().getAssetMisconfigurationTechniques(assetId);

    expect(rows.map((row) => `${row.techniqueExternalId} ${row.function} ${row.kind}`)).toEqual(['T1557 prevent legacy_protocol']);
    expect(rows[0]).toMatchObject({ evidenceId: legacy, check: 'tls-pqc', port: null });
  });

  it('gives a pair two rules name once, on the asset and on the finding', async () => {
    const assetId = await createAsset();
    await misconfiguration(assetId, 'legacy_protocol');
    await scoped().createMappingRule(legacyRuleInput({
      name: 'Ours: legacy protocol on DIT-PQC', capabilityId: await capabilityIdOf('DIT-PQC'), enabled: true, check: 'tls-pqc', kind: 'legacy_protocol',
      techniques: [{ techniqueExternalId: 'T1557', function: 'renders_unusable' }],
    }));
    const rule = await defaultRule('legacy_protocol');
    await scoped().updateMappingRule(rule.id, legacyRuleInput(ruleInput(rule, [{ techniqueExternalId: 'T1557', function: 'prevent' }, { techniqueExternalId: 'T1557', function: 'renders_unusable' }])));

    expect(pairs(await scoped().getMisconfigurationTechniques({ check: 'tls-pqc', kind: 'legacy_protocol' }))).toEqual(['T1557 prevent', 'T1557 renders_unusable']);
    expect(pairs(await scoped().getAssetMisconfigurationTechniques(assetId))).toEqual(['T1557 prevent', 'T1557 renders_unusable']);
    expect(await scoped().getMisconfigurationTechniques({ check: 'tls-pqc', kind: 'unrecognised_line' })).toEqual([]);
  });

  it('never reads another tenant\'s misconfigurations or rules', async () => {
    const other = await createTenantWithAdmin(services);
    const otherAsset = await createAsset(other.origin);
    await misconfiguration(otherAsset, 'legacy_protocol', { tenant: other.tenantId });
    const otherRule = (await listFlat(other.origin)).find((rule) => rule.isDefault && rule.misconfigurationKind === 'legacy_protocol')!;

    expect(await scoped().getAssetMisconfigurationTechniques(otherAsset)).toEqual([]);
    expect(pairs(await scoped(other.origin).getAssetMisconfigurationTechniques(otherAsset))).toEqual(['T1557 prevent']);
    await expect(scoped().updateMappingRule(otherRule.id, legacyRuleInput(ruleInput(otherRule, [])))).rejects.toThrow();
    expect(pairs((await listFlat(other.origin)).find((rule) => rule.id === otherRule.id)!.techniques)).toEqual(['T1557 prevent']);
  });
});
