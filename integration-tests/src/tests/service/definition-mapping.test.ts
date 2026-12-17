import type { EventOrigin, MisconfigurationCheck, MisconfigurationKind, ObservationMessage } from '@app/module';
import {
  assetEvidence,
  assetEvidenceSourceEffects,
  conditionOfLegacyPair,
  controlCapabilities,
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
  TLS_PQC_REACH,
} from '@app/module';
import { and, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, techniqueMessage, tlsPqcMessage, weaknessMessage } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { condition, definitionMappingState, ruleInput } from '../../helpers/mapping-rules';
import { expectMappingDerived } from '../../helpers/mapping-derivation';

const services = createTestServices(db);

afterEach(expectMappingDerived);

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

  /** The definition of a technique test OpenAEV reported for a family. */
  const familyDefinition = async (testsFunction: 'prevent' | 'detect', family: string): Promise<string> =>
    (await db.select({ id: findingDefinitions.id }).from(findingDefinitions).where(and(
      eq(findingDefinitions.tenantId, tenantId), eq(findingDefinitions.testsFunction, testsFunction), eq(findingDefinitions.testsFamily, family),
    )))[0].id;

  const definitionOf = async (identifier: string): Promise<string> =>
    (await db.select({ id: findingDefinitions.id }).from(findingDefinitions)
      .where(and(eq(findingDefinitions.tenantId, tenantId), eq(findingDefinitions.identifier, identifier))))[0].id;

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

  it('should map a check to its layer, measured at 80% of the asset, with the techniques it opens, the connector as origin', async () => {
    await syncMisconfiguration(await asset(), 'tls-pqc', 'no_tls13');

    const mapping = await scoped().getFindingMapping({ type: 'misconfiguration', check: 'tls-pqc', kind: 'no_tls13', detail: null });

    expect(mapping.controls).toEqual([expect.objectContaining({
      externalId: 'DIT-PQC', layerOf: 'DIT', effect: 'measures', reach: 0.8, removed: false,
      origins: [{ kind: 'source', ruleId: null, ruleName: null, ruleMode: null, source: 'openaev' }],
    })]);
    expect(mapping.techniques.map((technique) => technique.techniqueExternalId).sort()).toEqual(['T1040', 'T1557']);
    expect(mapping.techniques[0].tactics.length).toBeGreaterThan(0);
    expect(mapping.changes.map((change) => change.cause)).toEqual(['source_asserted', 'source_asserted', 'source_asserted']);
  });

  it('should map what a technique test votes on by the controls OpenAEV declares for its family, a rule adding its own', async () => {
    const assetId = await asset();
    await scoped().createMappingRule(ruleInput('Detecting EDR', await capabilityIdOf('SIEM'), { kind: 'attack_simulation', testsFamily: 'XDR', testsFunction: 'detect' }));
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [
      techniqueTested(assetId, 'prevent', 'EDR'), techniqueTested(assetId, 'detect', 'XDR'), techniqueTested(assetId, 'detect', 'SOAR'),
    ]);
    const edrPrevent = await familyDefinition('prevent', 'EDR');
    const xdrDetect = await familyDefinition('detect', 'XDR');
    const soar = await familyDefinition('detect', 'SOAR');

    expect(await controlsOf(soar)).toEqual([]);
    expect(await controlsOf(xdrDetect)).toEqual(['EDR', 'NDR', 'SEG', 'SIEM']);
    expect(await controlsOf(edrPrevent)).toEqual(['EDR', 'OSH']);
    const mapping = await scoped().getFindingMapping({ type: 'technique', externalId: 'T1003', expectationType: 'detection' });
    expect(mapping.definitions.map((definition) => definition.testsFamily)).toEqual(['SOAR', 'XDR']);
    const xdrControls = mapping.controls.filter((control) => control.definitionId === xdrDetect);
    expect(xdrControls.every((control) => control.effect === 'votes')).toBe(true);
    expect(xdrControls.filter((control) => control.externalId !== 'SIEM').every((control) => control.origins.every((origin) => origin.source === 'openaev'))).toBe(true);
  });

  it('should count, for each definition, the assets it was found on', async () => {
    const [first, second] = [await asset(), await asset()];
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [
      techniqueTested(first, 'detect', 'XDR'), techniqueTested(second, 'detect', 'XDR'), techniqueTested(first, 'detect', 'SOAR'),
    ]);

    const mapping = await scoped().getFindingMapping({ type: 'technique', externalId: 'T1003', expectationType: 'detection' });

    expect(mapping.definitions.map((definition) => [definition.testsFamily, definition.assets])).toEqual([['SOAR', 1], ['XDR', 2]]);
  });

  it('should count no asset for a definition found on none', async () => {
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [techniqueTested(await asset(), 'detect', 'XDR')]);
    const [found] = await db.select().from(findingDefinitions).where(eq(findingDefinitions.tenantId, tenantId));
    await db.insert(findingDefinitions).values({ ...found, id: uuidv7(), identifier: found.identifier.replace('XDR', 'NDR'), testsFamily: 'NDR', createdAt: undefined, updatedAt: undefined });

    const mapping = await scoped().getFindingMapping({ type: 'technique', externalId: 'T1003', expectationType: 'detection' });

    expect(mapping.definitions.map((definition) => [definition.testsFamily, definition.assets])).toEqual([['NDR', 0], ['XDR', 1]]);
  });

  it('should leave the mapping as it stands through a rule\'s creation, edit, disabling, enabling and deletion, the next message of the observation applying it', async () => {
    const assetId = await asset();
    const push = () => services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([
      { source: 'scanner', externalId: 'push-1', asset: { supportingAssetId: assetId }, weakness: 'SMB signing not required', status: 'open', observedAt: new Date() },
    ]);
    await push();
    const definitionId = await definitionOf('smb signing not required');
    const capabilityId = await capabilityIdOf('OSH');
    const input = ruleInput('SMB', capabilityId, { kind: 'misconfiguration', code: { match: 'regex', value: '^SMB ' } });
    const standing = async () => ({ mapping: await definitionMappingState(), findings: await db.select().from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId)) });
    const unchangedBy = async (change: () => Promise<unknown>) => {
      const before = await standing();
      await change();
      expect(await standing()).toEqual(before);
    };

    const { id } = await scoped().createMappingRule({ ...input, enabled: false });
    await unchangedBy(() => scoped().setMeasurementRuleEnabled(id, true));
    expect(await controlsOf(definitionId)).toEqual([]);
    await push();
    expect(await controlsOf(definitionId)).toEqual(['OSH']);
    const [rule] = await db.select({ type: measurementRules.type, check: measurementRules.misconfigurationCheck }).from(measurementRules).where(eq(measurementRules.id, id));
    expect(rule).toEqual({ type: 'mapping', check: null });

    await unchangedBy(() => scoped().updateMappingRule(id, { ...input, condition: condition({ kind: 'misconfiguration', code: { match: 'regex', value: '^rdp.' } }) }));
    await push();
    expect(await controlsOf(definitionId)).toEqual([]);
    await unchangedBy(() => scoped().updateMappingRule(id, input));
    await push();
    expect(await controlsOf(definitionId)).toEqual(['OSH']);
    await unchangedBy(() => scoped().setMeasurementRuleEnabled(id, false));
    await push();
    expect(await controlsOf(definitionId)).toEqual([]);
    await scoped().setMeasurementRuleEnabled(id, true);
    await push();
    await unchangedBy(() => scoped().deleteMeasurementRules([id]));
    expect(await controlsOf(definitionId)).toEqual(['OSH']);

    expect((await changesOf(definitionId)).map(({ change, cause }) => `${change}:${cause}`)).toEqual([
      'added:rule_applied', 'fell:rule_no_longer_applies', 'added:rule_applied', 'fell:rule_no_longer_applies', 'added:rule_applied',
    ]);
    expect(await db.select().from(measurementRules).where(eq(measurementRules.id, id))).toEqual([]);
  });

  it('should keep a removed value out when the connector asserts it again and a rule adds it, with its techniques, until a restore gives it back', async () => {
    const assetId = await asset();
    await syncMisconfiguration(assetId, 'tls-pqc', 'no_hybrid_key_exchange');
    const definitionId = await definitionOf('hybrid_key_exchange');
    const layerId = await capabilityIdOf('DIT-PQC');
    const address = { type: 'misconfiguration' as const, check: 'tls-pqc' as const, kind: 'no_hybrid_key_exchange' as const, detail: null };

    await scoped().removeMappingValue({ definitionId, capabilityId: layerId, techniqueExternalId: null });
    await scoped().createMappingRule({
      name: 'Hybrid key exchange', enabled: true, mode: 'add',
      condition: condition({ kind: 'compliance_check', code: { match: 'exact', value: 'hybrid_key_exchange' } }),
      controls: [{ capabilityId: layerId, measures: false, reach: null, techniques: [{ techniqueExternalId: 'T1040', function: 'renders_unusable' }] }],
    });
    await syncMisconfiguration(assetId, 'tls-pqc', 'no_hybrid_key_exchange');

    const removed = await scoped().getFindingMapping(address);
    expect(removed.controls.map((control) => control.removed)).toEqual([true]);
    expect(removed.techniques.map((technique) => [technique.techniqueExternalId, technique.removed, technique.removedWithControl]).sort())
      .toEqual([['T1020.001', true, true], ['T1040', true, true], ['T1557', true, true]]);

    await scoped().restoreMappingValue({ definitionId, capabilityId: layerId, techniqueExternalId: null });
    const restored = await scoped().getFindingMapping(address);
    expect([...restored.controls, ...restored.techniques].every((value) => !value.removed)).toBe(true);
    expect(restored.changes.filter((change) => change.userName !== null).map((change) => [change.change, change.cause, change.capabilityExternalId])).toEqual([
      ['restored', 'restored_by_user', 'DIT-PQC'],
      ['removed', 'removed_by_user', 'DIT-PQC'],
    ]);
  });

  it('should map every definition to what the rules by check and kind, the connector\'s families and its checks give, a weakness rule taking every source', async () => {
    const assetId = await asset();
    const ndr = await capabilityIdOf('NDR');
    const pairs = [
      ...MISCONFIGURATION_DEFECT_KIND_VALUES.filter((kind) => kind !== 'openaev_weakness' && kind !== 'xtm_one_weakness' && kind !== 'outside_weakness').map((kind) => ({ check: 'tls-pqc' as const, kind })),
      { check: 'openaev-weakness' as const, kind: 'openaev_weakness' as const },
      { check: 'xtm-one-weakness' as const, kind: 'xtm_one_weakness' as const },
    ];
    const legacy = pairs.map((pair) => ({ ...pair, id: uuidv7() }));
    await db.insert(measurementRules).values(legacy.map(({ id, check, kind }) => {
      const { kind: definitionKind, code } = conditionOfLegacyPair({ check, kind });
      return {
        id, ruleGroupId: id, tenantId, name: `Older ${check} ${kind}`, type: 'misconfiguration' as const, capabilityId: ndr, enabled: true,
        misconfigurationCheck: check, misconfigurationKind: kind, definitionKind, codeMatch: code?.match ?? null, codeValue: code?.value ?? null,
      };
    }));
    await db.insert(measurementRuleTechniques).values(legacy.map(({ id }) => ({ tenantId, ruleId: id, techniqueExternalId: 'T1040', function: 'detect' as const })));
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [
      ...[...TLS_PQC_CHECK_KINDS, 'unrecognised_line' as const].map((kind) => misconfigurationMessage(assetId, 'tls-pqc', kind)),
      misconfigurationMessage(assetId, 'openaev-weakness', 'openaev_weakness', 'Directory listing'),
      ...(['EDR', 'XDR', 'NDR', 'SOAR'] as const).flatMap((platform) => [techniqueTested(assetId, 'prevent', platform), techniqueTested(assetId, 'detect', platform)]),
    ]);
    await syncMisconfiguration(assetId, 'xtm-one-weakness', 'xtm_one_weakness', 'SMB signing not required');

    const rules = await db.select({ id: measurementRules.id, capabilityId: measurementRules.capabilityId, check: measurementRules.misconfigurationCheck, kind: measurementRules.misconfigurationKind })
      .from(measurementRules).where(and(eq(measurementRules.tenantId, tenantId), eq(measurementRules.type, 'misconfiguration'), eq(measurementRules.enabled, true)));
    const ruleTechniques = Map.groupBy(await db.select().from(measurementRuleTechniques).where(eq(measurementRuleTechniques.tenantId, tenantId)), (row) => row.ruleId);
    const familyControls = Map.groupBy(await db
      .select({ family: securityPlatformFamilies.platformTypeKey, capabilityId: securityPlatformFamilyControls.capabilityId })
      .from(securityPlatformFamilyControls)
      .innerJoin(securityPlatformFamilies, eq(securityPlatformFamilies.id, securityPlatformFamilyControls.familyId)), (row) => row.family);
    const measured = await Promise.all(MEASURED_CONTROLS.map(async (control) => ({ ...control, capabilityId: await capabilityIdOf(control.capabilityExternalId) })));
    const [layer, inTransit] = [await capabilityIdOf('DIT-PQC'), await capabilityIdOf('DIT')];
    const defects: Partial<Record<MisconfigurationKind, Array<string>>> = {
      no_hybrid_key_exchange: ['T1040', 'T1557', 'T1020.001'].map((technique) => `${layer}:${technique}:renders_unusable`),
      no_tls13: ['T1040', 'T1557'].map((technique) => `${layer}:${technique}:renders_unusable`),
      legacy_protocol: [`${inTransit}:T1557:prevent`],
      weak_certificate: [`${inTransit}:T1557:prevent`],
    };
    const findings = await db
      .select({ definitionId: assetEvidence.definitionId, check: assetEvidence.misconfigurationCheck, kind: assetEvidence.misconfigurationKind, platform: assetEvidence.securityPlatformType })
      .from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId));
    const mapped = Map.groupBy(await db.select().from(findingDefinitionMappings).where(eq(findingDefinitionMappings.tenantId, tenantId)), (row) => row.definitionId);

    const today = (finding: (typeof findings)[number]) => {
      const controls: Record<string, { measures: boolean, reach: number | null }> = {};
      const techniques = new Set<string>();
      const misconfiguration = finding.check !== null && !isTlsPqcCheckKind(finding.kind ?? '');
      const weaknessRule = (rule: (typeof rules)[number]) => rule.check !== 'tls-pqc' && (rule.kind === 'openaev_weakness' || rule.kind === 'xtm_one_weakness');
      for (const rule of rules.filter((candidate) => (candidate.check === finding.check && candidate.kind === finding.kind) || (misconfiguration && weaknessRule(candidate)))) {
        controls[rule.capabilityId] = { measures: false, reach: null };
        (ruleTechniques.get(rule.id) ?? []).forEach((row) => techniques.add(`${rule.capabilityId}:${row.techniqueExternalId}:${row.function}`));
      }
      (familyControls.get(finding.platform ?? '') ?? []).forEach((row) => {
        controls[row.capabilityId] = { measures: false, reach: null };
      });
      measured.filter((control) => control.checkName === finding.check && finding.kind !== null && isTlsPqcCheckKind(finding.kind)).forEach((control) => {
        controls[control.capabilityId] = { measures: true, reach: TLS_PQC_REACH };
      });
      for (const defect of defects[finding.kind ?? 'unrecognised_line'] ?? []) {
        const [capabilityId] = defect.split(':');
        controls[capabilityId] ??= { measures: false, reach: null };
        techniques.add(defect);
      }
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

  describe('a source\'s effects', () => {
    const smb = 'SMB signing not required';
    const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 0, minutes));
    const weakness = (id: string, assetId: string, minutes: number, extra: Partial<ObservationMessage> = {}): ObservationMessage =>
      ({ ...weaknessMessage({ id, assetId, observedAt: at(minutes), name: smb }), ...extra });
    const effects = (controls: NonNullable<ObservationMessage['effects']>['controls']): Partial<ObservationMessage> => ({ effects: { controls } });
    const smbAddress = { type: 'misconfiguration' as const, check: 'openaev-weakness' as const, kind: 'openaev_weakness' as const, detail: smb };
    const apply = (messages: ReadonlyArray<ObservationMessage>) => services.withOrigin(connectorOrigin).supportingAssets.applyObservations(connectorId, messages);
    const sourceValues = async (definitionId: string) => (await db
      .select({ control: controlCapabilities.externalId, technique: findingDefinitionMappings.techniqueExternalId, source: findingDefinitionMappings.source })
      .from(findingDefinitionMappings)
      .innerJoin(controlCapabilities, eq(controlCapabilities.id, findingDefinitionMappings.capabilityId))
      .where(and(eq(findingDefinitionMappings.definitionId, definitionId), eq(findingDefinitionMappings.origin, 'source'))))
      .map((row) => `${row.source}:${row.control}:${row.technique ?? ''}`).sort();

    it('should write what an accepted message touches on its definition, the source as origin, and answer the ids it does not know', async () => {
      const assetId = await asset();

      const [applied] = await apply([weakness('obs-1', assetId, 1, effects([
        { id: 'OSH', techniques: [{ id: 'T1021.002', function: 'prevent' }, { id: 'T9999', function: 'prevent' }] },
        { id: 'NOT-A-CONTROL' },
      ]))]);

      expect(applied.answer).toEqual({ outcome: 'accepted', ignoredEffects: { controls: ['NOT-A-CONTROL'], techniques: ['T9999'] } });
      const definitionId = await definitionOf('smb signing not required');
      expect(await sourceValues(definitionId)).toEqual(['openaev:OSH:', 'openaev:OSH:T1021.002']);
      const mapping = await scoped().getFindingMapping(smbAddress);
      expect(mapping.controls.map((control) => [control.externalId, control.origins])).toEqual([
        ['OSH', [{ kind: 'source', ruleId: null, ruleName: null, ruleMode: null, source: 'openaev' }]],
      ]);
      expect(mapping.changes.map((change) => [change.change, change.cause, change.origin, change.source])).toEqual([
        ['added', 'source_asserted', 'source', 'openaev'],
        ['added', 'source_asserted', 'source', 'openaev'],
      ]);
    });

    it('should keep a value while one open observation of its source carries it, and let it fall when none does', async () => {
      const [first, second] = [await asset(), await asset()];
      const osh = effects([{ id: 'OSH' }]);
      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [weakness('obs-a', first, 1, osh), weakness('obs-b', second, 1, osh)]);
      const definitionId = await definitionOf('smb signing not required');

      const [older] = await apply([weakness('obs-a', first, 0, effects([]))]);
      expect(older.answer).toEqual({ outcome: 'ignored', reason: 'older' });
      expect(await db.select().from(assetEvidenceSourceEffects)).toHaveLength(2);
      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [weakness('obs-a', first, 2)]);
      expect(await db.select().from(assetEvidenceSourceEffects)).toHaveLength(1);
      expect(await sourceValues(definitionId)).toEqual(['openaev:OSH:']);
      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [weakness('obs-a', first, 3, effects([{ id: 'NDR' }]))]);
      expect(await sourceValues(definitionId)).toEqual(['openaev:NDR:', 'openaev:OSH:']);
      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [weakness('obs-a', first, 4, { status: 'withdrawn' })]);
      expect(await sourceValues(definitionId)).toEqual(['openaev:OSH:']);
      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [weakness('obs-b', second, 4, effects([]))]);

      expect(await sourceValues(definitionId)).toEqual([]);
      expect((await changesOf(definitionId)).map(({ change, cause }) => `${change}:${cause}`)).toEqual([
        'added:source_asserted', 'added:source_asserted', 'fell:source_closed', 'fell:source_changed',
      ]);
    });

    it('should keep a rule\'s value on a definition when the source\'s latest message names no effects, the source\'s values falling as changed', async () => {
      const assetId = await asset();
      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [
        weakness('obs-1', assetId, 1, effects([{ id: 'OSH', techniques: [{ id: 'T1021.002', function: 'prevent' }] }])),
      ]);
      await scoped().createMappingRule(ruleInput('SMB', await capabilityIdOf('NDR'), { name: { match: 'regex', value: '^smb' } }));

      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [weakness('obs-1', assetId, 2)]);

      const mapping = await scoped().getFindingMapping(smbAddress);
      expect(mapping.controls.map((control) => [control.externalId, control.origins.map((origin) => [origin.kind, origin.ruleName])])).toEqual([
        ['NDR', [['rule', 'SMB']]],
      ]);
      expect(await sourceValues(await definitionOf('smb signing not required'))).toEqual([]);
      expect(mapping.changes.filter((change) => change.origin === 'source').map((change) => `${change.change}:${change.cause}`).sort()).toEqual([
        'added:source_asserted', 'added:source_asserted', 'fell:source_changed', 'fell:source_changed',
      ]);
    });

    it('should keep a value a person removed out when its source asserts it again, until a restore', async () => {
      const assetId = await asset();
      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [weakness('obs-1', assetId, 1, effects([{ id: 'OSH' }]))]);
      const definitionId = await definitionOf('smb signing not required');
      const value = { definitionId, capabilityId: await capabilityIdOf('OSH'), techniqueExternalId: null };

      await scoped().removeMappingValue(value);
      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [weakness('obs-1', assetId, 2, { status: 'fixed' })]);
      await fileObservations(services.withOrigin(connectorOrigin), connectorId, [weakness('obs-1', assetId, 3, effects([{ id: 'OSH' }]))]);
      expect((await scoped().getFindingMapping(smbAddress)).controls.map((control) => [control.externalId, control.removed])).toEqual([['OSH', true]]);

      await scoped().restoreMappingValue(value);
      expect((await scoped().getFindingMapping(smbAddress)).controls.map((control) => [control.externalId, control.removed])).toEqual([['OSH', false]]);
    });

    it('should show a rule\'s reach over a source\'s on the control both measure', async () => {
      const assetId = await asset();
      await scoped().createMappingRule(ruleInput('Half the layer', await capabilityIdOf('DIT-PQC'), { kind: 'compliance_check', code: { match: 'exact', value: 'tls13_supported' } }, { measures: 0.5 }));
      await syncMisconfiguration(assetId, 'tls-pqc', 'no_tls13');

      const [control] = (await scoped().getFindingMapping({ type: 'misconfiguration', check: 'tls-pqc', kind: 'no_tls13', detail: null })).controls;

      expect(control.reach).toBe(0.5);
      expect(control.origins.map((origin) => origin.kind).sort()).toEqual(['rule', 'source']);
    });

    it('should let a rule in replace mode replace what the connector declares for a check, which the mapping shows replaced', async () => {
      const assetId = await asset();
      const certificate = (minutes: number) => apply([tlsPqcMessage({ id: 'obs-cert', assetId, observedAt: at(minutes), kind: 'weak_certificate', port: 443, failed: true })]);
      await certificate(1);
      const address = { type: 'misconfiguration' as const, check: 'tls-pqc' as const, kind: 'weak_certificate' as const, detail: null };
      expect((await scoped().getFindingMapping(address)).controls.map((control) => control.externalId).sort()).toEqual(['DIT', 'DIT-PQC']);

      await scoped().createMappingRule(ruleInput('Certificates', await capabilityIdOf('PKI'), { kind: 'compliance_check', code: { match: 'exact', value: 'certificate_not_weak' } }, { mode: 'replace' }));
      expect((await scoped().getFindingMapping(address)).controls.map((control) => control.externalId).sort()).toEqual(['DIT', 'DIT-PQC']);
      await certificate(2);

      const mapping = await scoped().getFindingMapping(address);
      expect(mapping.controls.map((control) => [control.externalId, control.origins.map((origin) => origin.kind), control.replaced])).toEqual([
        ['PKI', ['rule'], false],
        ['DIT', ['source'], true],
        ['DIT-PQC', ['source'], true],
      ]);
      expect(mapping.techniques.filter((technique) => !technique.replaced)).toEqual([]);
      expect(mapping.replacedBy.map((rule) => rule.ruleName)).toEqual(['Certificates']);
    });
  });
});
