import type { EventOrigin, TlsPqcCheckKind } from '@app/module';
import { assetEvidence, controlCapabilities, findingDefinitions, MeasurementRuleRefusedError, TLS_PQC_CHECK_CODES } from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, tlsPqcMessage } from '../../helpers/finding-messages';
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
  let connector: { origin: EventOrigin, id: string };

  const scoped = (as: EventOrigin = origin) => services.withOrigin(as).controlPoints;

  /** Each rule as its first control, which is its only one for every rule read here. */
  const listFlat = async (as: EventOrigin = origin) => (await scoped(as).listMeasurementRulesWithMatches())
    .map((rule) => ({ ...rule.controls[0], id: rule.id, name: rule.name, enabled: rule.enabled }));

  /** The rules a tenant writes to count each `tls-pqc` defect against the protection it breaks, with the techniques it opens. */
  const RULES = {
    no_hybrid_key_exchange: { control: 'DIT-PQC', techniques: ['T1040', 'T1557', 'T1020.001'].map((techniqueExternalId) => ({ techniqueExternalId, function: 'renders_unusable' as const })) },
    no_tls13: { control: 'DIT-PQC', techniques: ['T1040', 'T1557'].map((techniqueExternalId) => ({ techniqueExternalId, function: 'renders_unusable' as const })) },
    legacy_protocol: { control: 'DIT', techniques: [{ techniqueExternalId: 'T1557', function: 'prevent' as const }] },
    weak_certificate: { control: 'DIT', techniques: [{ techniqueExternalId: 'T1557', function: 'prevent' as const }] },
  } as const;
  type RuledKind = keyof typeof RULES;
  const RULED_KINDS: ReadonlyArray<RuledKind> = ['no_hybrid_key_exchange', 'no_tls13', 'legacy_protocol', 'weak_certificate'];

  const writeRules = async (as: EventOrigin = origin): Promise<void> => {
    for (const kind of RULED_KINDS) {
      const rule = RULES[kind];
      await scoped(as).createMappingRule(legacyRuleInput({
        name: `tls-pqc: ${kind}`, capabilityId: await capabilityIdOf(rule.control), enabled: true, check: 'tls-pqc', kind, techniques: [...rule.techniques],
      }));
    }
  };

  const ruleOf = async (kind: RuledKind, as: EventOrigin = origin) => (await listFlat(as)).find((rule) => rule.name === `tls-pqc: ${kind}`)!;

  const ruleInput = (rule: Awaited<ReturnType<typeof ruleOf>>, kind: RuledKind, techniques: Array<{ techniqueExternalId: string, function: 'prevent' | 'detect' | 'renders_unusable' }>) => ({
    name: rule.name,
    capabilityId: rule.capabilityId,
    enabled: rule.enabled,
    check: 'tls-pqc' as const,
    kind,
    techniques,
  });

  const createAsset = async (as: EventOrigin = origin): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(as).supportingAssets.createSupportingAsset({
      id, name: `asset-${id}`, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'web_application',
    });
    return id;
  };

  const openaevOf = async (as: EventOrigin, tenantId: string): Promise<{ origin: EventOrigin, id: string }> => {
    const serviceAccountId = uuidv7();
    await services.withOrigin(as).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(as).integrationSettings.configureIntegration('openaev', serviceAccountId);
    const connectorOrigin: EventOrigin = { type: 'connector', serviceAccountId, tenantId };
    return { origin: connectorOrigin, id: (await services.withOrigin(connectorOrigin).integrationSettings.getConnectorId('openaev'))! };
  };

  /** A `tls-pqc` check OpenAEV reports on a port, failed unless `passed`, declaring nothing it touches so the rules alone map it. */
  const misconfiguration = async (
    supportingAssetId: string,
    kind: TlsPqcCheckKind,
    { passed = false, port = 443, by = connector }: { passed?: boolean, port?: number, by?: { origin: EventOrigin, id: string } } = {},
  ): Promise<string> => {
    await fileObservations(services.withOrigin(by.origin), by.id, [{
      ...tlsPqcMessage({ id: `${supportingAssetId}:${kind}:${port}`, assetId: supportingAssetId, observedAt: new Date(), kind, port, failed: !passed }),
      effects: undefined,
    }]);
    const [{ id }] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .innerJoin(findingDefinitions, eq(findingDefinitions.id, assetEvidence.definitionId))
      .where(and(eq(assetEvidence.supportingAssetId, supportingAssetId), eq(findingDefinitions.code, TLS_PQC_CHECK_CODES[kind])));
    return id;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    origin = setup.origin;
    connector = await openaevOf(origin, setup.tenantId);
    await writeRules();
  });

  it('keeps the techniques each rule names', async () => {
    const byName = Object.fromEntries((await listFlat()).map((rule) => [rule.name, pairs(rule.techniques)]));

    expect(byName).toEqual({
      'tls-pqc: legacy_protocol': ['T1557 prevent'],
      'tls-pqc: weak_certificate': ['T1557 prevent'],
      'tls-pqc: no_hybrid_key_exchange': ['T1020.001 renders_unusable', 'T1040 renders_unusable', 'T1557 renders_unusable'],
      'tls-pqc: no_tls13': ['T1040 renders_unusable', 'T1557 renders_unusable'],
    });
  });

  it('lists what a rule may name: the catalogue edges of its control, one per technique and function', async () => {
    const edges = await scoped().getCapabilityTechniques(await capabilityIdOf('DIT-PQC'));

    expect(edges.map((edge) => `${edge.techniqueExternalId} ${edge.function}`)).toContain('T1020.001 renders_unusable');
    expect(edges.every((edge) => edge.function === 'renders_unusable' && edge.name.length > 0)).toBe(true);
  });

  it('lets a rule change its name, its techniques and its switch', async () => {
    const rule = await ruleOf('legacy_protocol');
    await scoped().updateMappingRule(rule.id, legacyRuleInput({
      ...ruleInput(rule, 'legacy_protocol', [{ techniqueExternalId: 'T1557', function: 'prevent' }, { techniqueExternalId: 'T1040', function: 'renders_unusable' }]),
      name: 'Renamed',
      enabled: false,
    }));

    const updated = (await listFlat()).find((candidate) => candidate.id === rule.id)!;
    expect(updated).toMatchObject({ name: 'Renamed', enabled: false, capabilityId: rule.capabilityId });
    expect(pairs(updated.techniques)).toEqual(['T1040 renders_unusable', 'T1557 prevent']);
  });

  it('refuses a technique its control or layer does not act on', async () => {
    const rule = await ruleOf('no_hybrid_key_exchange');

    await expect(scoped().updateMappingRule(rule.id, legacyRuleInput(ruleInput(rule, 'no_hybrid_key_exchange', [{ techniqueExternalId: 'T1557', function: 'prevent' }]))))
      .rejects.toBeInstanceOf(MeasurementRuleRefusedError);
    expect(pairs((await ruleOf('no_hybrid_key_exchange')).techniques)).toHaveLength(3);
  });

  it('lets a rule name no technique, and another rule name its own on the control it chose', async () => {
    const rule = await ruleOf('no_tls13');
    await scoped().updateMappingRule(rule.id, legacyRuleInput(ruleInput(rule, 'no_tls13', [])));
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
    await misconfiguration(assetId, 'weak_certificate', { passed: true });
    await scoped().setMeasurementRuleEnabled((await ruleOf('no_tls13')).id, false);
    await misconfiguration(assetId, 'no_tls13');

    const rows = await scoped().getAssetMisconfigurationTechniques(assetId);

    expect(rows.map((row) => `${row.techniqueExternalId} ${row.function} ${row.findingName}`)).toEqual([
      'T1020.001 renders_unusable Hybrid key exchange',
      'T1040 renders_unusable Hybrid key exchange',
      'T1557 prevent Legacy protocols refused',
      'T1557 renders_unusable Hybrid key exchange',
    ]);
    expect(rows.find((row) => row.evidenceId === legacy)).toMatchObject({ check: null, checkName: 'legacy protocols refused', sources: ['openaev'] });
    expect(new Set(rows.map((row) => row.evidenceId))).toEqual(new Set([legacy, hybrid]));
  });

  it('reads a check found on two ports once, on the one finding holding both', async () => {
    const assetId = await createAsset();
    const legacy = await misconfiguration(assetId, 'legacy_protocol');
    expect(await misconfiguration(assetId, 'legacy_protocol', { port: 8443 })).toBe(legacy);

    const rows = await scoped().getAssetMisconfigurationTechniques(assetId);

    expect(rows.map((row) => `${row.techniqueExternalId} ${row.function} ${row.findingName}`)).toEqual(['T1557 prevent Legacy protocols refused']);
    expect(rows[0]).toMatchObject({ evidenceId: legacy, check: null, checkName: 'legacy protocols refused' });
  });

  it('gives a pair two rules name once, on the asset and on the finding', async () => {
    const assetId = await createAsset();
    await scoped().createMappingRule(legacyRuleInput({
      name: 'Ours: legacy protocol on DIT-PQC', capabilityId: await capabilityIdOf('DIT-PQC'), enabled: true, check: 'tls-pqc', kind: 'legacy_protocol',
      techniques: [{ techniqueExternalId: 'T1557', function: 'renders_unusable' }],
    }));
    const rule = await ruleOf('legacy_protocol');
    await scoped().updateMappingRule(rule.id, legacyRuleInput(ruleInput(rule, 'legacy_protocol', [{ techniqueExternalId: 'T1557', function: 'prevent' }, { techniqueExternalId: 'T1557', function: 'renders_unusable' }])));
    await misconfiguration(assetId, 'legacy_protocol');

    expect(pairs(await scoped().getMisconfigurationTechniques({ checkName: 'legacy protocols refused' }))).toEqual(['T1557 prevent', 'T1557 renders_unusable']);
    expect(pairs(await scoped().getAssetMisconfigurationTechniques(assetId))).toEqual(['T1557 prevent', 'T1557 renders_unusable']);
    expect(await scoped().getMisconfigurationTechniques({ check: 'tls-pqc', kind: 'unrecognised_line', detail: null })).toEqual([]);
  });

  it('never reads another tenant\'s misconfigurations or rules', async () => {
    const other = await createTenantWithAdmin(services);
    const otherAsset = await createAsset(other.origin);
    await writeRules(other.origin);
    await misconfiguration(otherAsset, 'legacy_protocol', { by: await openaevOf(other.origin, other.tenantId) });
    const otherRule = await ruleOf('legacy_protocol', other.origin);

    expect(await scoped().getAssetMisconfigurationTechniques(otherAsset)).toEqual([]);
    expect(pairs(await scoped(other.origin).getAssetMisconfigurationTechniques(otherAsset))).toEqual(['T1557 prevent']);
    await expect(scoped().updateMappingRule(otherRule.id, legacyRuleInput(ruleInput(otherRule, 'legacy_protocol', [])))).rejects.toThrow();
    expect(pairs((await listFlat(other.origin)).find((rule) => rule.id === otherRule.id)!.techniques)).toEqual(['T1557 prevent']);
  });
});
