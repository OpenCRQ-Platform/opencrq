import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin, MappingRuleCondition, MisconfigurationCheck, MisconfigurationKind, ObservationMessage } from '@app/module';
import {
  assetEvidence,
  controlCapabilities,
  defaultMisconfigurationRuleId,
  findingDefinitionMappingChanges,
  findingDefinitionMappings,
  findingDefinitions,
  isTlsPqcCheckKind,
  MEASURED_CONTROLS,
  measurementRules,
  measurementRuleTechniques,
  MISCONFIGURATION_DEFECT_KIND_VALUES,
  securityPlatformFamilies,
  securityPlatformFamilyControls,
  TLS_PQC_CHECK_KINDS,
} from '@app/module';
import { and, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, techniqueMessage, tlsPqcMessage, weaknessMessage } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
const conditionBackfill = (): string => {
  const file = readdirSync(MIGRATIONS).find((name) => name.endsWith('_definition_mapping_rules.sql'))!;
  return /UPDATE "measurement_rules" SET[^;]*;/.exec(readFileSync(join(MIGRATIONS, file), 'utf8'))![0];
};

const condition = (value: Partial<MappingRuleCondition> & Pick<MappingRuleCondition, 'kind' | 'namespace'>): MappingRuleCondition =>
  ({ codePattern: null, testsFamily: null, testsFunction: null, ...value });

describe('Definition mapping', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  const scoped = () => services.withOrigin(adminOrigin).controlPoints;

  const capabilityIdOf = async (externalId: string): Promise<string> =>
    (await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, externalId)))[0].id;

  const asset = async (): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
      id, name: `Host ${id.slice(-6)}`, description: null, ownerId: null, exposure: 'internal', categoryId: 'host',
    });
    return id;
  };

  const misconfigurationMessage = (supportingAssetId: string, check: MisconfigurationCheck, kind: MisconfigurationKind, detail: string | null = null): ObservationMessage => {
    const fixture = { id: uuidv7(), assetId: supportingAssetId, observedAt: new Date() };
    return check === 'tls-pqc'
      ? tlsPqcMessage({ ...fixture, kind, port: 443, failed: true })
      : weaknessMessage({ ...fixture, name: detail! });
  };

  const techniqueTested = (supportingAssetId: string, tested: 'detect' | 'prevent', platform: string): ObservationMessage =>
    techniqueMessage({ id: uuidv7(), assetId: supportingAssetId, observedAt: new Date(), technique: 'T1003', tested, family: platform, scenario: 'scenario-a' });

  const syncMisconfiguration = async (supportingAssetId: string, check: MisconfigurationCheck, kind: MisconfigurationKind, detail: string | null = null) => {
    if (check === 'xtm-one-weakness') {
      await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([
        { source: 'scanner', externalId: uuidv7(), asset: { supportingAssetId }, weakness: detail!, status: 'open', observedAt: new Date() },
      ]);
      return;
    }
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [misconfigurationMessage(supportingAssetId, check, kind, detail)]);
  };

  /** An OpenAEV expectation, filed as the evidence trigger files one. */
  const expectation = async (externalId: string, testsFunction: 'prevent' | 'detect', family: string): Promise<string> => {
    const id = uuidv7();
    const type = testsFunction === 'prevent' ? 'prevention' : 'detection';
    await db.insert(findingDefinitions).values([{
      id, tenantId, kind: 'expectation', namespace: 'openaev', identifier: `${externalId}:${type}:${family}`, code: `${externalId}:${type}:${family}`,
      name: externalId, testsTechniques: [externalId], testsFunction, testsFamily: family,
    }]);
    return id;
  };

  const definitionOf = async (namespace: string, identifier: string): Promise<string> =>
    (await db.select({ id: findingDefinitions.id }).from(findingDefinitions)
      .where(and(eq(findingDefinitions.tenantId, tenantId), eq(findingDefinitions.namespace, namespace), eq(findingDefinitions.identifier, identifier))))[0].id;

  const controlsOf = async (definitionId: string) => (await db
    .selectDistinct({ externalId: controlCapabilities.externalId })
    .from(findingDefinitionMappings)
    .innerJoin(controlCapabilities, eq(controlCapabilities.id, findingDefinitionMappings.capabilityId))
    .where(and(eq(findingDefinitionMappings.definitionId, definitionId), sql`${findingDefinitionMappings.techniqueExternalId} IS NULL`)))
    .map((row) => row.externalId).sort();

  const changesOf = async (definitionId: string) => db
    .select({ change: findingDefinitionMappingChanges.change, cause: findingDefinitionMappingChanges.cause, technique: findingDefinitionMappingChanges.techniqueExternalId })
    .from(findingDefinitionMappingChanges)
    .where(eq(findingDefinitionMappingChanges.definitionId, definitionId))
    .orderBy(findingDefinitionMappingChanges.createdAt, findingDefinitionMappingChanges.id);

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    connectorId = (await services.withOrigin(connectorOrigin).integrationSettings.getConnectorId('openaev'))!;
  });

  it('should map a check filed after the default rules to its layer, measured at 80% of the asset, with the techniques it opens', async () => {
    await syncMisconfiguration(await asset(), 'tls-pqc', 'no_tls13');

    const mapping = await scoped().getFindingMapping({ type: 'misconfiguration', check: 'tls-pqc', kind: 'no_tls13', detail: null });

    expect(mapping.controls).toEqual([expect.objectContaining({
      externalId: 'DIT-PQC', layerOf: 'DIT', effect: 'measures', reach: 0.8, removed: false,
      origins: expect.arrayContaining([expect.objectContaining({ ruleName: 'tls-pqc: no TLS 1.3' }), expect.objectContaining({ ruleName: 'tls-pqc: measures the post-quantum key exchange' })]),
    })]);
    expect(mapping.controls[0].origins).toHaveLength(2);
    expect(mapping.techniques.map((technique) => technique.techniqueExternalId).sort()).toEqual(['T1040', 'T1557']);
    expect(mapping.techniques[0].tactics.length).toBeGreaterThan(0);
    expect(mapping.changes.map((change) => change.cause)).toEqual(['definition_filed', 'definition_filed', 'definition_filed', 'definition_filed']);
  });

  it('should map what an expectation tests by defence family and function, as the platform families did', async () => {
    const edrPrevent = await expectation('T1059', 'prevent', 'EDR');
    const xdrDetect = await expectation('T1059', 'detect', 'XDR');
    const soar = await expectation('T1059', 'detect', 'SOAR');

    expect(await controlsOf(edrPrevent)).toEqual(['EDR', 'OSH']);
    expect(await controlsOf(xdrDetect)).toEqual(['EDR', 'NDR', 'SEG']);
    expect(await controlsOf(soar)).toEqual([]);

    await scoped().createMappingRule({
      name: 'Detecting EDR', capabilityId: await capabilityIdOf('SIEM'), enabled: true, measures: false, reach: null,
      condition: condition({ kind: 'expectation', namespace: 'openaev', testsFamily: 'XDR', testsFunction: 'detect' }),
    });

    expect(await controlsOf(xdrDetect)).toEqual(['EDR', 'NDR', 'SEG', 'SIEM']);
    expect(await controlsOf(edrPrevent)).toEqual(['EDR', 'OSH']);
    const mapping = await scoped().getFindingMapping({ type: 'technique', externalId: 'T1059', expectationType: 'detection' });
    expect(mapping.definitions.map((definition) => definition.testsFamily)).toEqual(['SOAR', 'XDR']);
    expect(mapping.controls.filter((control) => control.definitionId === xdrDetect).every((control) => control.effect === 'votes')).toBe(true);
  });

  it('should follow a rule through its creation, edit, disabling, enabling and deletion, logging each value it moves', async () => {
    const assetId = await asset();
    await syncMisconfiguration(assetId, 'xtm-one-weakness', 'xtm_one_weakness', 'SMB signing not required');
    const definitionId = await definitionOf('xtm-one', 'smb signing not required');
    const capabilityId = await capabilityIdOf('OSH');
    const input = {
      name: 'SMB', capabilityId, enabled: true, measures: false, reach: null,
      condition: condition({ kind: 'misconfiguration', namespace: 'xtm-one', codePattern: 'SMB *' }),
    };

    const { id } = await scoped().createMappingRule(input);
    expect(await controlsOf(definitionId)).toEqual(['OSH']);
    const [rule] = await db.select({ type: measurementRules.type, check: measurementRules.misconfigurationCheck }).from(measurementRules).where(eq(measurementRules.id, id));
    expect(rule).toEqual({ type: 'mapping', check: null });

    await scoped().updateMappingRule(id, { ...input, condition: condition({ kind: 'misconfiguration', namespace: 'xtm-one', codePattern: 'rdp?*' }) });
    expect(await controlsOf(definitionId)).toEqual([]);
    await scoped().updateMappingRule(id, input);
    await scoped().setMeasurementRuleEnabled(id, false);
    await scoped().setMeasurementRuleEnabled(id, true);
    await scoped().deleteMeasurementRules([id]);

    expect(await controlsOf(definitionId)).toEqual([]);
    expect((await changesOf(definitionId)).map(({ change, cause }) => `${change}:${cause}`)).toEqual([
      'added:rule_created', 'fell:rule_edited', 'added:rule_edited', 'fell:rule_disabled', 'added:rule_enabled', 'fell:rule_deleted',
    ]);
    expect(await db.select().from(measurementRules).where(eq(measurementRules.id, id))).toEqual([]);
  });

  it('should keep a removed value out after a rule edit, with its techniques, until a restore gives it back', async () => {
    await syncMisconfiguration(await asset(), 'tls-pqc', 'no_hybrid_key_exchange');
    const definitionId = await definitionOf('tls-pqc', 'hybrid_key_exchange');
    const layerId = await capabilityIdOf('DIT-PQC');
    const address = { type: 'misconfiguration' as const, check: 'tls-pqc' as const, kind: 'no_hybrid_key_exchange' as const, detail: null };

    await scoped().removeMappingValue({ definitionId, capabilityId: layerId, techniqueExternalId: null });
    const ruleId = defaultMisconfigurationRuleId(tenantId, { check: 'tls-pqc', kind: 'no_hybrid_key_exchange' });
    await scoped().updateMappingRule(ruleId, {
      name: 'ignored', capabilityId: layerId, enabled: true, measures: false, reach: null,
      condition: condition({ kind: 'expectation', namespace: 'tls-pqc', codePattern: 'hybrid_key_exchange' }),
      techniques: [{ techniqueExternalId: 'T1040', function: 'renders_unusable' }],
    });

    const removed = await scoped().getFindingMapping(address);
    expect(removed.controls.map((control) => control.removed)).toEqual([true]);
    expect(removed.techniques.map((technique) => [technique.techniqueExternalId, technique.removed, technique.removedWithControl])).toEqual([['T1040', true, true]]);

    await scoped().restoreMappingValue({ definitionId, capabilityId: layerId, techniqueExternalId: null });
    const restored = await scoped().getFindingMapping(address);
    expect([...restored.controls, ...restored.techniques].every((value) => !value.removed)).toBe(true);
    expect(restored.changes.filter((change) => change.userName !== null).map((change) => [change.change, change.cause, change.capabilityExternalId])).toEqual([
      ['restored', 'restored_by_user', 'DIT-PQC'],
      ['removed', 'removed_by_user', 'DIT-PQC'],
    ]);
  });

  it('should keep the controls, techniques and enabled state of a rule a tenant created before the mapping', async () => {
    await syncMisconfiguration(await asset(), 'tls-pqc', 'legacy_protocol');
    const definitionId = await definitionOf('tls-pqc', 'legacy_protocol_refused');
    const id = uuidv7();
    const capabilityId = await capabilityIdOf('DIT-PQC');
    await db.insert(measurementRules).values([{
      id, tenantId, name: 'Older rule', type: 'misconfiguration', capabilityId, enabled: false,
      misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'legacy_protocol', definitionKind: 'misconfiguration', namespace: 'xtm-one',
    }]);
    await db.insert(measurementRuleTechniques).values([{ tenantId, ruleId: id, techniqueExternalId: 'T1557', function: 'renders_unusable' }]);

    await db.execute(sql.raw(conditionBackfill()));
    expect((await db.select({ enabled: measurementRules.enabled }).from(measurementRules).where(eq(measurementRules.id, id)))[0].enabled).toBe(false);
    await scoped().setMeasurementRuleEnabled(id, true);

    const [rule] = await db.select().from(measurementRules).where(eq(measurementRules.id, id));
    expect(rule).toEqual(expect.objectContaining({
      type: 'misconfiguration', capabilityId, enabled: true, definitionKind: 'expectation', namespace: 'tls-pqc', codePattern: 'legacy_protocol_refused',
    }));
    const mapping = await db.select({ ruleId: findingDefinitionMappings.ruleId, technique: findingDefinitionMappings.techniqueExternalId })
      .from(findingDefinitionMappings).where(and(eq(findingDefinitionMappings.definitionId, definitionId), eq(findingDefinitionMappings.ruleId, id)));
    expect(mapping.map((row) => row.technique)).toEqual(expect.arrayContaining([null, 'T1557']));
  });

  it('should map every definition to what the rules by check and kind, the platform families and the measured layer gave, a rule of each pair carried over', async () => {
    const assetId = await asset();
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [
      ...[...TLS_PQC_CHECK_KINDS, 'unrecognised_line' as const].map((kind) => misconfigurationMessage(assetId, 'tls-pqc', kind)),
      misconfigurationMessage(assetId, 'openaev-weakness', 'openaev_weakness', 'Directory listing'),
      ...(['EDR', 'XDR', 'NDR', 'SOAR'] as const).flatMap((platform) => [techniqueTested(assetId, 'prevent', platform), techniqueTested(assetId, 'detect', platform)]),
    ]);
    await syncMisconfiguration(assetId, 'xtm-one-weakness', 'xtm_one_weakness', 'SMB signing not required');
    const ndr = await capabilityIdOf('NDR');
    const pairs = [
      ...MISCONFIGURATION_DEFECT_KIND_VALUES.filter((kind) => kind !== 'openaev_weakness' && kind !== 'xtm_one_weakness').map((kind) => ({ check: 'tls-pqc' as const, kind })),
      { check: 'openaev-weakness' as const, kind: 'openaev_weakness' as const },
      { check: 'xtm-one-weakness' as const, kind: 'xtm_one_weakness' as const },
    ];
    const legacy = pairs.map((pair) => ({ ...pair, id: uuidv7() }));
    await db.insert(measurementRules).values(legacy.map(({ id, check, kind }) => ({
      id, tenantId, name: `Older ${check} ${kind}`, type: 'misconfiguration' as const, capabilityId: ndr, enabled: true,
      misconfigurationCheck: check, misconfigurationKind: kind, definitionKind: 'vulnerability' as const, namespace: 'cve',
    })));
    await db.insert(measurementRuleTechniques).values(legacy.map(({ id }) => ({ tenantId, ruleId: id, techniqueExternalId: 'T1040', function: 'detect' as const })));
    await db.execute(sql.raw(conditionBackfill()));

    const rules = await db.select({ id: measurementRules.id, capabilityId: measurementRules.capabilityId, check: measurementRules.misconfigurationCheck, kind: measurementRules.misconfigurationKind })
      .from(measurementRules).where(and(eq(measurementRules.tenantId, tenantId), eq(measurementRules.type, 'misconfiguration'), eq(measurementRules.enabled, true)));
    const ruleTechniques = Map.groupBy(await db.select().from(measurementRuleTechniques).where(eq(measurementRuleTechniques.tenantId, tenantId)), (row) => row.ruleId);
    const familyControls = Map.groupBy(await db
      .select({ family: securityPlatformFamilies.platformTypeKey, capabilityId: securityPlatformFamilyControls.capabilityId })
      .from(securityPlatformFamilyControls)
      .innerJoin(securityPlatformFamilies, eq(securityPlatformFamilies.id, securityPlatformFamilyControls.familyId)), (row) => row.family);
    const measured = await Promise.all(MEASURED_CONTROLS.map(async (control) => ({ ...control, capabilityId: await capabilityIdOf(control.capabilityExternalId) })));
    const findings = await db
      .select({ definitionId: assetEvidence.definitionId, check: assetEvidence.misconfigurationCheck, kind: assetEvidence.misconfigurationKind, platform: assetEvidence.securityPlatformType })
      .from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId));
    const mapped = Map.groupBy(await db.select().from(findingDefinitionMappings).where(eq(findingDefinitionMappings.tenantId, tenantId)), (row) => row.definitionId);

    const today = (finding: (typeof findings)[number]) => {
      const controls: Record<string, { measures: boolean, reach: number | null }> = {};
      const techniques = new Set<string>();
      for (const rule of rules.filter((candidate) => candidate.check === finding.check && candidate.kind === finding.kind)) {
        controls[rule.capabilityId] = { measures: false, reach: null };
        (ruleTechniques.get(rule.id) ?? []).forEach((row) => techniques.add(`${rule.capabilityId}:${row.techniqueExternalId}:${row.function}`));
      }
      (familyControls.get(finding.platform ?? '') ?? []).forEach((row) => {
        controls[row.capabilityId] = { measures: false, reach: null };
      });
      measured.filter((control) => control.checkName === finding.check && finding.kind !== null && isTlsPqcCheckKind(finding.kind)).forEach((control) => {
        controls[control.capabilityId] = { measures: true, reach: control.reach };
      });
      return { controls, techniques: [...techniques].sort() };
    };
    const ofMapping = (definitionId: string) => {
      const rows = mapped.get(definitionId) ?? [];
      const controls: Record<string, { measures: boolean, reach: number | null }> = {};
      for (const row of rows.filter((candidate) => candidate.techniqueExternalId === null)) {
        controls[row.capabilityId] = row.measures ? { measures: true, reach: row.reach } : controls[row.capabilityId] ?? { measures: false, reach: null };
      }
      return { controls, techniques: [...new Set(rows.filter((row) => row.techniqueExternalId !== null).map((row) => `${row.capabilityId}:${row.techniqueExternalId}:${row.function}`))].sort() };
    };

    expect(findings).toHaveLength(17);
    for (const finding of findings) {
      expect({ finding, ...ofMapping(finding.definitionId) }).toEqual({ finding, ...today(finding) });
    }
  });
});
