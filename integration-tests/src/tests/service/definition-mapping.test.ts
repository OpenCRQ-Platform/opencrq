import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin, MappingRuleCondition, MisconfigurationCheck, MisconfigurationKind } from '@app/module';
import {
  controlCapabilities,
  defaultMisconfigurationRuleId,
  findingDefinitionMappingChanges,
  findingDefinitionMappings,
  findingDefinitions,
  measurementRules,
  measurementRuleTechniques,
} from '@app/module';
import { and, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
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
    (await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, externalId)))[0]!.id;

  const asset = async (): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
      id, name: `Host ${id.slice(-6)}`, description: null, ownerId: null, exposure: 'internal', categoryId: 'host',
    });
    return id;
  };

  const syncMisconfiguration = async (supportingAssetId: string, check: MisconfigurationCheck, kind: MisconfigurationKind, detail: string | null = null) => {
    await services.withOrigin(connectorOrigin).supportingAssets.bulkUpsertEvidence([{
      id: uuidv7(),
      evaluatedAt: new Date(),
      supportingAssetId,
      cveId: null,
      mitreTechniqueId: null,
      expectationType: null,
      securityPlatformType: null,
      sourceScenarioId: null,
      misconfigurationCheck: check,
      misconfigurationKind: kind,
      misconfigurationPort: check === 'tls-pqc' ? 443 : null,
      misconfigurationDetail: detail,
      isExposed: true,
      connectorId,
      sourceFindingId: uuidv7(),
    }]);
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
      .where(and(eq(findingDefinitions.tenantId, tenantId), eq(findingDefinitions.namespace, namespace), eq(findingDefinitions.identifier, identifier))))[0]!.id;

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
    expect(mapping.controls[0]!.origins).toHaveLength(2);
    expect(mapping.techniques.map((technique) => technique.techniqueExternalId).sort()).toEqual(['T1040', 'T1557']);
    expect(mapping.techniques[0]!.tactics.length).toBeGreaterThan(0);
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
    expect((await db.select({ enabled: measurementRules.enabled }).from(measurementRules).where(eq(measurementRules.id, id)))[0]!.enabled).toBe(false);
    await scoped().setMeasurementRuleEnabled(id, true);

    const [rule] = await db.select().from(measurementRules).where(eq(measurementRules.id, id));
    expect(rule).toEqual(expect.objectContaining({
      type: 'misconfiguration', capabilityId, enabled: true, definitionKind: 'expectation', namespace: 'tls-pqc', codePattern: 'legacy_protocol_refused',
    }));
    const mapping = await db.select({ ruleId: findingDefinitionMappings.ruleId, technique: findingDefinitionMappings.techniqueExternalId })
      .from(findingDefinitionMappings).where(and(eq(findingDefinitionMappings.definitionId, definitionId), eq(findingDefinitionMappings.ruleId, id)));
    expect(mapping.map((row) => row.technique)).toEqual(expect.arrayContaining([null, 'T1557']));
  });
});
