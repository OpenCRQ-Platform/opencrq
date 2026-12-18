import type { EventOrigin, ObservationMessage } from '@app/module';
import {
  assetEvidenceSources,
  controlCapabilities,
  cve as cves,
  findingDefinitionMappingChanges,
  findingDefinitionMappings,
  findingDefinitions,
  MappingRulesBusyError,
  MappingRuleTooSlowError,
  MeasurementRuleRefusedError,
  TLS_PQC_CHECK_KINDS,
} from '@app/module';
import { and, asc, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { cveMessage, fileObservations, techniqueMessage, tlsPqcMessage, weaknessMessage } from '../../helpers/finding-messages';
import { condition, ruleInput } from '../../helpers/mapping-rules';
import { expectMappingDerived } from '../../helpers/mapping-derivation';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const SMB = 'SMB signing not required';
const SMB_V1 = 'SMB v1 enabled';
const RDP = 'RDP exposed';

/** A promise opened from outside, to step concurrent transactions one statement at a time. */
const gate = () => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
};

afterEach(expectMappingDerived);

describe('Mapping rules on what a source says', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let minute = 0;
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

  /** An OpenAEV weakness on the asset, each call a later reading of the same observation. */
  const openaev = async (id: string, assetId: string, name: string, extra: Partial<ObservationMessage> = {}) => {
    minute += 1;
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [
      { ...weaknessMessage({ id, assetId, observedAt: new Date(Date.UTC(2026, 11, 1, 0, minute)), name }), ...extra },
    ]);
  };

  const effects = (...controls: Array<string>): Partial<ObservationMessage> => ({ effects: { degrades: controls.map((control) => ({ control })) } });

  const xtmOne = async (externalId: string, supportingAssetId: string, weakness: string, status: 'open' | 'fixed' = 'open') =>
    services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([
      { source: 'scanner', externalId, asset: { supportingAssetId }, weakness, status, observedAt: new Date() },
    ]);

  const definitionOf = async (identifier: string): Promise<string> =>
    (await db.select({ id: findingDefinitions.id }).from(findingDefinitions)
      .where(and(eq(findingDefinitions.tenantId, tenantId), eq(findingDefinitions.identifier, identifier))))[0].id;

  /** Each control row of the definition's mapping, as `origin:control`, a source by its type. */
  const valuesOf = async (definitionId: string) => (await db
    .select({ origin: findingDefinitionMappings.origin, source: findingDefinitionMappings.source, control: controlCapabilities.externalId })
    .from(findingDefinitionMappings)
    .innerJoin(controlCapabilities, eq(controlCapabilities.id, findingDefinitionMappings.capabilityId))
    .where(and(eq(findingDefinitionMappings.definitionId, definitionId), sql`${findingDefinitionMappings.techniqueExternalId} IS NULL`)))
    .map((row) => `${row.source ?? row.origin}:${row.control}`).sort();

  const changesOf = async (definitionId: string) => (await db
    .select({ change: findingDefinitionMappingChanges.change, cause: findingDefinitionMappingChanges.cause, source: findingDefinitionMappingChanges.source })
    .from(findingDefinitionMappingChanges)
    .where(eq(findingDefinitionMappingChanges.definitionId, definitionId))
    .orderBy(asc(findingDefinitionMappingChanges.createdAt), asc(findingDefinitionMappingChanges.id)))
    .map(({ change, cause, source }) => `${change}:${cause}${source === null ? '' : `:${source}`}`);

  /** Each line the log of the definition's controls gains through `step`, as `change:cause:control`, sorted. */
  const loggedBy = async (definitionId: string, step: () => Promise<unknown>): Promise<Array<string>> => {
    const logged = async () => (await db
      .select({ id: findingDefinitionMappingChanges.id, change: findingDefinitionMappingChanges.change, cause: findingDefinitionMappingChanges.cause, control: controlCapabilities.externalId })
      .from(findingDefinitionMappingChanges)
      .innerJoin(controlCapabilities, eq(controlCapabilities.id, findingDefinitionMappingChanges.capabilityId))
      .where(and(eq(findingDefinitionMappingChanges.definitionId, definitionId), sql`${findingDefinitionMappingChanges.techniqueExternalId} IS NULL`)));
    const before = new Set((await logged()).map((line) => line.id));
    await step();
    return (await logged()).filter((line) => !before.has(line.id)).map(({ change, cause, control }) => `${change}:${cause}:${control}`).sort();
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    minute = 0;
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    connectorId = (await services.withOrigin(connectorOrigin).integrationSettings.getConnectorId('openaev'))!;
  });

  it('should target by source, name and code together, an exact value ignoring case and spaces, once per definition whatever its findings', async () => {
    const [first, second] = [await asset(), await asset()];
    const [osh, ndr, seg] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR'), await capabilityIdOf('SEG')];
    await scoped().createMappingRule(ruleInput('OpenAEV SMB', osh, { source: 'openaev', name: { match: 'regex', value: '^smb' } }));
    await scoped().createMappingRule(ruleInput('SMB signing', ndr, { name: { match: 'exact', value: '  smb   SIGNING not REQUIRED ' } }));
    await scoped().createMappingRule(ruleInput('SMB v1', seg, { kind: 'misconfiguration', code: { match: 'exact', value: 'SMB V1 enabled' } }));

    await openaev('obs-1', first, SMB);
    await openaev('obs-2', second, SMB);
    await xtmOne('push-1', first, SMB_V1);
    const [smb, smbV1] = [await definitionOf('smb signing not required'), await definitionOf('smb v1 enabled')];

    expect(await valuesOf(smb)).toEqual(['rule:NDR', 'rule:OSH']);
    expect(await valuesOf(smbV1)).toEqual(['rule:SEG']);
  });

  it('should refuse a rule with no condition, or with a regular expression that does not compile, before writing anything', async () => {
    const osh = await capabilityIdOf('OSH');
    const before = await scoped().listMeasurementRules();

    await expect(scoped().createMappingRule(ruleInput('Nothing', osh, {}))).rejects.toBeInstanceOf(MeasurementRuleRefusedError);
    await expect(scoped().createMappingRule(ruleInput('Broken', osh, { name: { match: 'regex', value: 'smb (' } }))).rejects.toBeInstanceOf(MeasurementRuleRefusedError);
    await expect(scoped().previewMappingRule(condition({ code: { match: 'regex', value: '[' } }), 10, 'add')).rejects.toBeInstanceOf(MeasurementRuleRefusedError);
    await expect(scoped().createMappingRule(ruleInput('Repeated', osh, { name: { match: 'regex', value: '(smb) \\1' } }))).rejects.toThrow(/refers back to a group/);
    await expect(scoped().previewMappingRule(condition({ code: { match: 'regex', value: '^(a)\\1$' } }), 10, 'add')).rejects.toThrow(/refers back to a group/);
    await expect(scoped().previewMappingRule(condition({ code: { match: 'regex', value: '^a\\\\1$' } }), 10, 'add')).resolves.toMatchObject({ definitions: 0, uniqueFindings: [] });

    expect(await scoped().listMeasurementRules()).toHaveLength(before.length);
  });

  it('should refuse a second rule holding the same conditions on one of its controls, and let a rule keep its own', async () => {
    const [osh, ndr] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR')];
    const smbCode = { kind: 'misconfiguration' as const, code: { match: 'regex' as const, value: '^SMB ' } };
    const { id } = await scoped().createMappingRule(ruleInput('SMB on OSH', osh, smbCode));

    const twice = ruleInput('SMB again', ndr, smbCode);
    await expect(scoped().createMappingRule({ ...twice, controls: [...twice.controls, { capabilityId: osh, measures: false, reach: null }] }))
      .rejects.toThrow(/these conditions already exists/);
    await expect(scoped().createMappingRule(ruleInput('SMB replaced', osh, smbCode, { mode: 'replace' }))).rejects.toThrow(/these conditions already exists/);
    await expect(scoped().createMappingRule(ruleInput('SMB on NDR', ndr, smbCode))).resolves.toMatchObject({ id: expect.any(String) });
    await expect(scoped().createMappingRule(ruleInput('SMB by name', osh, { ...smbCode, name: { match: 'exact', value: 'SMB signing not required' } })))
      .resolves.toMatchObject({ id: expect.any(String) });
    await expect(scoped().updateMappingRule(id, ruleInput('SMB on OSH, renamed', osh, smbCode))).resolves.toBeUndefined();
  });

  it('should read a source condition on the sender of each message, and let the value fall when the observation that carried it closes', async () => {
    const assetId = await asset();
    const osh = await capabilityIdOf('OSH');
    await scoped().createMappingRule(ruleInput('XTM One weaknesses', osh, { source: 'xtm_one', kind: 'misconfiguration' }));
    await openaev('obs-1', assetId, SMB_V1);
    const definitionId = await definitionOf('smb v1 enabled');
    expect(await valuesOf(definitionId)).toEqual([]);

    await xtmOne('push-1', assetId, SMB_V1);
    expect(await valuesOf(definitionId)).toEqual(['rule:OSH']);
    await xtmOne('push-1', assetId, SMB_V1, 'fixed');
    expect(await db.select({ status: assetEvidenceSources.status }).from(assetEvidenceSources).where(eq(assetEvidenceSources.source, 'xtm_one'))).toEqual([{ status: 'fixed' }]);

    expect(await valuesOf(definitionId)).toEqual([]);
    expect(await changesOf(definitionId)).toEqual(['added:rule_applied', 'fell:source_closed']);
  });

  it('should add to what a source says in add mode, and in replace mode set it aside for the messages entering while the rule is enabled', async () => {
    const assetId = await asset();
    const osh = effects('OSH');
    await openaev('obs-1', assetId, SMB, osh);
    const definitionId = await definitionOf('smb signing not required');
    const ndr = await capabilityIdOf('NDR');
    const input = ruleInput('SMB is a network matter', ndr, { source: 'openaev', name: { match: 'exact', value: SMB } }, { mode: 'replace' });
    const address = { type: 'misconfiguration' as const, check: 'reported-weakness' as const, kind: 'reported_weakness' as const, detail: SMB };
    const shown = async () => (await scoped().getFindingMapping(address)).controls
      .map((control) => `${control.externalId}:${control.replaced}:${control.origins.map((origin) => origin.ruleMode ?? origin.ruleName ?? origin.source).join()}`).sort();

    const added = await scoped().createMappingRule({ ...input, mode: 'add' });
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH']);
    await openaev('obs-1', assetId, SMB, osh);
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'rule:NDR']);
    await scoped().deleteMeasurementRules([added.id]);
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'rule:NDR']);
    await openaev('obs-1', assetId, SMB, osh);
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH']);

    const { id } = await scoped().createMappingRule(input);
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH']);
    await openaev('obs-1', assetId, SMB, effects('OSH', 'SEG'));
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);
    expect((await scoped().getFindingMapping(address)).replacedBy).toEqual([{ ruleId: id, ruleName: 'SMB is a network matter' }]);
    expect(await shown()).toEqual(['NDR:false:replace', 'OSH:true:openaev', 'SEG:true:openaev']);
    expect(await scoped().previewMappingRule(input.condition, 10, 'replace')).toMatchObject({
      definitions: 1,
      assets: 1,
      uniqueFindings: [{ id: definitionId, name: SMB, sources: ['openaev'], assets: 1 }],
      replaced: { definitions: 1, sources: ['openaev'], example: { definitionName: SMB, source: 'openaev' } },
    });
    expect((await scoped().previewMappingRule(input.condition, 10, 'add')).replaced).toBeNull();

    await scoped().setMeasurementRuleEnabled(id, false);
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);
    await openaev('obs-1', assetId, SMB, effects('OSH', 'SEG'));
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'openaev:SEG']);
    await scoped().setMeasurementRuleEnabled(id, true);
    await openaev('obs-1', assetId, SMB, effects('OSH', 'SEG'));
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);
    await scoped().deleteMeasurementRules([id]);

    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);
    const deleted = await scoped().getFindingMapping(address);
    expect(deleted.replacedBy).toEqual([{ ruleId: null, ruleName: 'SMB is a network matter' }]);
    expect(deleted.controls.find((control) => control.externalId === 'NDR')?.origins).toEqual([
      { kind: 'rule', ruleId: null, ruleName: 'SMB is a network matter', ruleMode: 'replace', source: null },
    ]);
    await openaev('obs-1', assetId, SMB, effects('OSH', 'SEG'));
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'openaev:SEG']);
    expect((await changesOf(definitionId)).filter((line) => line.endsWith(':openaev'))).toEqual([
      'added:source_asserted:openaev',
      'fell:rule_replaces_sources:openaev',
      'added:rule_no_longer_applies:openaev', 'added:rule_no_longer_applies:openaev',
      'fell:rule_replaces_sources:openaev', 'fell:rule_replaces_sources:openaev',
      'added:rule_no_longer_applies:openaev', 'added:rule_no_longer_applies:openaev',
    ]);
  });

  it('should name a replace rule with two controls once on the finding it replaces, before and after its deletion and through an edit dropping a control', async () => {
    const assetId = await asset();
    const [ndr, seg] = [await capabilityIdOf('NDR'), await capabilityIdOf('SEG')];
    const input = {
      ...ruleInput('SMB is a network matter', ndr, { name: { match: 'exact', value: SMB } }, { mode: 'replace' }),
      controls: [{ capabilityId: ndr, measures: false, reach: null }, { capabilityId: seg, measures: false, reach: null }],
    };
    const { id } = await scoped().createMappingRule(input);
    await openaev('obs-1', assetId, SMB, effects('OSH'));
    const address = { type: 'misconfiguration' as const, check: 'reported-weakness' as const, kind: 'reported_weakness' as const, detail: SMB };
    const ruleOrigins = async () => (await scoped().getFindingMapping(address)).controls
      .map((control) => `${control.externalId}:${control.origins.filter((origin) => origin.kind === 'rule').map((origin) => origin.ruleName).join()}`).sort();

    expect((await scoped().getFindingMapping(address)).replacedBy).toEqual([{ ruleId: id, ruleName: 'SMB is a network matter' }]);
    expect(await ruleOrigins()).toEqual(['NDR:SMB is a network matter', 'OSH:', 'SEG:SMB is a network matter']);

    await scoped().updateMappingRule(id, { ...input, controls: [input.controls[1]] });
    expect((await scoped().getFindingMapping(address)).replacedBy).toEqual([{ ruleId: id, ruleName: 'SMB is a network matter' }]);

    await scoped().deleteMeasurementRules([id]);
    expect((await scoped().getFindingMapping(address)).replacedBy).toEqual([{ ruleId: null, ruleName: 'SMB is a network matter' }]);
    expect(await ruleOrigins()).toEqual(['NDR:SMB is a network matter', 'OSH:', 'SEG:SMB is a network matter']);
  });

  it('should show and count a value in the mode its rule had when the message entered, until a later message reads the edited rule', async () => {
    const assetId = await asset();
    const ndr = await capabilityIdOf('NDR');
    const input = ruleInput('SMB is a network matter', ndr, { name: { match: 'exact', value: SMB } });
    const { id } = await scoped().createMappingRule(input);
    await openaev('obs-1', assetId, SMB, effects('OSH'));
    const definitionId = await definitionOf('smb signing not required');
    const address = { type: 'misconfiguration' as const, check: 'reported-weakness' as const, kind: 'reported_weakness' as const, detail: SMB };
    const shown = async () => {
      const mapping = await scoped().getFindingMapping(address);
      return {
        replacedBy: mapping.replacedBy,
        controls: mapping.controls.map((control) => `${control.externalId}:${control.replaced}:${control.origins.map((origin) => origin.ruleMode ?? origin.source).join()}`).sort(),
      };
    };
    const asApplied = { replacedBy: [], controls: ['NDR:false:add', 'OSH:false:openaev'] };
    expect(await shown()).toEqual(asApplied);

    await scoped().updateMappingRule(id, { ...input, mode: 'replace' });
    expect(await shown()).toEqual(asApplied);
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'rule:NDR']);
    expect((await scoped().listMeasurementRules()).find((rule) => rule.id === id)?.mode).toBe('replace');

    await openaev('obs-1', assetId, SMB, effects('OSH'));
    expect(await shown()).toEqual({ replacedBy: [{ ruleId: id, ruleName: 'SMB is a network matter' }], controls: ['NDR:false:replace', 'OSH:true:openaev'] });
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);

    await scoped().updateMappingRule(id, { ...input, mode: 'add' });
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);
    await openaev('obs-1', assetId, SMB, effects('OSH'));
    expect(await shown()).toEqual(asApplied);
    expect((await changesOf(definitionId)).toSorted()).toEqual([
      'added:rule_applied', 'added:rule_no_longer_applies:openaev', 'added:source_asserted:openaev', 'fell:rule_replaces_sources:openaev',
    ]);
  });

  it.each(['deleted', 'disabled', 'edited'] as const)('should log only what a reopening moves once the rule its observation entered under was %s', async (change) => {
    const assetId = await asset();
    const [osh, ndr] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR')];
    const target = { name: { match: 'exact' as const, value: SMB } };
    const { id } = await scoped().createMappingRule(ruleInput('SMB is a host matter', osh, target));
    await openaev('obs-1', assetId, SMB);
    const definitionId = await definitionOf('smb signing not required');
    expect(await valuesOf(definitionId)).toEqual(['rule:OSH']);
    expect(await loggedBy(definitionId, () => openaev('obs-1', assetId, SMB, { status: 'fixed' }))).toEqual(['fell:source_closed:OSH']);

    if (change === 'deleted') {
      await scoped().deleteMeasurementRules([id]);
    } else if (change === 'disabled') {
      await scoped().setMeasurementRuleEnabled(id, false);
    } else {
      await scoped().updateMappingRule(id, ruleInput('SMB is a network matter', ndr, target));
    }
    expect(await loggedBy(definitionId, () => openaev('obs-1', assetId, SMB))).toEqual(change === 'edited' ? ['added:rule_applied:NDR'] : []);
    expect(await valuesOf(definitionId)).toEqual(change === 'edited' ? ['rule:NDR'] : []);
  });

  it('should log only what a reopening moves when the source declares something else on it', async () => {
    const assetId = await asset();
    await openaev('obs-1', assetId, SMB, effects('SEG'));
    const definitionId = await definitionOf('smb signing not required');
    expect(await loggedBy(definitionId, () => openaev('obs-1', assetId, SMB, { ...effects('SEG'), status: 'fixed' }))).toEqual(['fell:source_closed:SEG']);

    expect(await loggedBy(definitionId, () => openaev('obs-1', assetId, SMB, effects('OSH')))).toEqual(['added:source_asserted:OSH']);
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH']);
  });

  it('should log one fall when a message closes the observation in the call a rule stops matching it', async () => {
    const assetId = await asset();
    const { id } = await scoped().createMappingRule(ruleInput('SMB is a host matter', await capabilityIdOf('OSH'), { name: { match: 'exact', value: SMB } }));
    await openaev('obs-1', assetId, SMB);
    const definitionId = await definitionOf('smb signing not required');
    await scoped().setMeasurementRuleEnabled(id, false);

    expect(await loggedBy(definitionId, () => openaev('obs-1', assetId, SMB, { status: 'fixed' }))).toEqual(['fell:rule_no_longer_applies:OSH']);
    expect(await valuesOf(definitionId)).toEqual([]);
  });

  it('should move no rule value and log nothing on a message older than the one its observation holds, after a rule is created or disabled', async () => {
    const assetId = await asset();
    await openaev('obs-1', assetId, SMB, effects('OSH'));
    const definitionId = await definitionOf('smb signing not required');
    const older = () => services.withOrigin(connectorOrigin).supportingAssets.applyObservations(connectorId, [
      { ...weaknessMessage({ id: 'obs-1', assetId, observedAt: new Date(Date.UTC(2026, 10, 1)), name: SMB }), ...effects('OSH') },
    ]);
    const { id } = await scoped().createMappingRule(ruleInput('SMB is a network matter', await capabilityIdOf('NDR'), { name: { match: 'exact', value: SMB } }));

    expect(await loggedBy(definitionId, older)).toEqual([]);
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH']);
    await openaev('obs-1', assetId, SMB, effects('OSH'));
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'rule:NDR']);

    await scoped().setMeasurementRuleEnabled(id, false);
    expect(await loggedBy(definitionId, older)).toEqual([]);
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'rule:NDR']);
  });

  it('should make no control measured and none votable on an enabled rule alone, while no open observation carries its value', async () => {
    const assetId = await asset();
    const [ndr, idp] = [await capabilityIdOf('NDR'), await capabilityIdOf('IDP')];
    const check = () => {
      minute += 1;
      return fileObservations(services.withOrigin(connectorOrigin), connectorId, [{
        ...tlsPqcMessage({ id: 'check-1', assetId, observedAt: new Date(Date.UTC(2026, 11, 1, 0, minute)), kind: TLS_PQC_CHECK_KINDS[0], port: 443, failed: false }),
        ...effects(),
      }]);
    };
    const technique = () => {
      minute += 1;
      return fileObservations(services.withOrigin(connectorOrigin), connectorId, [{
        ...techniqueMessage({ id: 'test-1', assetId, observedAt: new Date(Date.UTC(2026, 11, 1, 0, minute)), technique: 'T1027', tested: 'prevent', platformType: 'EDR' }),
        ...effects(),
      }]);
    };
    const state = async () => ({
      measured: (await services.withOrigin(adminOrigin).crqIndicators.getMeasuredControlTests('NDR')) !== null,
      votable: (await services.withOrigin(adminOrigin).controlValidation.getAssetProtectingControls(assetId)).controls.find((control) => control.externalId === 'IDP')?.testable,
    });
    await check();
    await technique();
    await scoped().createMappingRule(ruleInput('The tls-pqc checks measure the network', ndr, { kind: 'compliance_check', subSource: 'tls-pqc' }, { measures: 0.8 }));
    await scoped().createMappingRule(ruleInput('Prevention tests vote on identity', idp, { kind: 'attack_simulation', testsFunction: 'prevent' }));

    expect(await state()).toEqual({ measured: false, votable: false });
    await check();
    await technique();
    expect(await state()).toEqual({ measured: true, votable: true });
  });

  it('should save one rule naming several controls as one row, map each, and switch and delete them together without moving what they mapped', async () => {
    const assetId = await asset();
    const [osh, ndr] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR')];
    const { id } = await scoped().createMappingRule({
      ...ruleInput('SMB everywhere', osh, { name: { match: 'regex', value: 'smb' } }),
      controls: [{ capabilityId: osh, measures: false, reach: null }, { capabilityId: ndr, measures: false, reach: null }],
    });
    await openaev('obs-1', assetId, SMB);
    const definitionId = await definitionOf('smb signing not required');

    const listed = (await scoped().listMeasurementRulesWithMatches()).filter((rule) => rule.name === 'SMB everywhere');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id, matchCount: 1, mode: 'add' });
    expect(listed[0].controls.map((control) => control.capabilityId).sort()).toEqual([osh, ndr].sort());
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR', 'rule:OSH']);

    await scoped().setMeasurementRuleEnabled(id, false);
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR', 'rule:OSH']);
    await scoped().setMeasurementRuleEnabled(id, true);
    await scoped().deleteMeasurementRules([id]);

    expect(await valuesOf(definitionId)).toEqual(['rule:NDR', 'rule:OSH']);
    expect((await scoped().listMeasurementRules()).filter((rule) => rule.name === 'SMB everywhere')).toEqual([]);
    await openaev('obs-1', assetId, SMB);
    expect(await valuesOf(definitionId)).toEqual([]);
  });

  it('should let a sync and a rule edit on the same definitions run one after the other, never into a deadlock', async () => {
    const assetId = await asset();
    await openaev('obs-lo', assetId, SMB);
    await openaev('obs-hi', assetId, SMB_V1);
    const [low, high] = [await definitionOf('smb signing not required'), await definitionOf('smb v1 enabled')].sort();
    const sourceOf = async (definitionId: string) => (await db.execute<{ id: string }>(sql`
      SELECT s.id FROM asset_evidence_sources s JOIN asset_evidence e ON e.id = s.asset_evidence_id WHERE e.definition_id = ${definitionId}`)).rows[0].id;
    const [lowSource, highSource] = [await sourceOf(low), await sourceOf(high)];
    const [osh, ndr] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR')];
    const input = ruleInput('SMB', ndr, { source: 'openaev', name: { match: 'regex', value: '^smb' } }, { mode: 'replace' });
    const { id } = await scoped().createMappingRule(input);
    const effect = (sourceId: string) => sql`
      INSERT INTO asset_evidence_source_effects (id, tenant_id, asset_evidence_source_id, capability_id) VALUES (${uuidv7()}, ${tenantId}, ${sourceId}, ${osh})`;
    const waitingOnTheRuleLock = async () => (await db.execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_locks WHERE locktype = 'advisory' AND classid = 1568 AND NOT granted`)).rows[0].waiting;

    let edit: Promise<void> | undefined;
    await db.transaction(async (sync) => {
      await sync.execute(effect(highSource));
      edit = scoped().updateMappingRule(id, { ...input, controls: [{ capabilityId: ndr, measures: false, reach: null }, { capabilityId: osh, measures: false, reach: null }] });
      await expect.poll(waitingOnTheRuleLock, { interval: 20, timeout: 5000 }).toBe(1);
      await sync.execute(effect(lowSource));
    });
    await edit;

    expect(await valuesOf(low)).toEqual(['openaev:OSH']);
    expect(await valuesOf(high)).toEqual(['openaev:OSH']);
  });

  it('should drop what a rule on a source held once the observation of that source is deleted, by itself or with its finding', async () => {
    const [first, second] = [await asset(), await asset()];
    const osh = await capabilityIdOf('OSH');
    await scoped().createMappingRule(ruleInput('XTM One weaknesses', osh, { source: 'xtm_one', kind: 'misconfiguration' }));
    await openaev('obs-1', first, SMB_V1);
    await xtmOne('push-1', first, SMB_V1);
    await xtmOne('push-2', second, RDP);
    const [smbV1, rdp] = [await definitionOf('smb v1 enabled'), await definitionOf('rdp exposed')];
    expect(await valuesOf(smbV1)).toEqual(['rule:OSH']);
    expect(await valuesOf(rdp)).toEqual(['rule:OSH']);

    await db.execute(sql`
      DELETE FROM asset_evidence_sources s USING asset_evidence e
      WHERE e.id = s.asset_evidence_id AND e.definition_id = ${smbV1} AND s.source = 'xtm_one'`);
    expect(await valuesOf(smbV1)).toEqual([]);
    expect(await changesOf(smbV1)).toEqual(['added:rule_applied', 'fell:source_closed']);

    await db.execute(sql`DELETE FROM asset_evidence WHERE tenant_id = ${tenantId} AND definition_id = ${rdp}`);
    expect(await valuesOf(rdp)).toEqual([]);
    expect(await changesOf(rdp)).toEqual(['added:rule_applied', 'fell:source_closed']);
  });

  it('should follow a re-report that changes the sub-source, on a rule on that sub-source, and hand the values back to the source', async () => {
    const assetId = await asset();
    const ndr = await capabilityIdOf('NDR');
    await scoped().createMappingRule(ruleInput('Nuclei says network', ndr, { subSource: 'nuclei' }, { mode: 'replace' }));
    await openaev('obs-1', assetId, SMB, { subSource: 'nuclei', effects: { degrades: [{ control: 'OSH' }] } });
    const definitionId = await definitionOf('smb signing not required');
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);

    await openaev('obs-1', assetId, SMB, { subSource: 'nmap', effects: { degrades: [{ control: 'OSH' }] } });
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH']);
    await openaev('obs-1', assetId, SMB, { subSource: 'nuclei', effects: { degrades: [{ control: 'OSH' }] } });
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);
    const changes = await changesOf(definitionId);
    expect(changes).toHaveLength(5);
    expect(changes[0]).toBe('added:rule_applied');
    expect(changes.slice(1, 3).sort()).toEqual(['added:rule_no_longer_applies:openaev', 'fell:rule_no_longer_applies']);
    expect(changes.slice(3).sort()).toEqual(['added:rule_applied', 'fell:rule_replaces_sources:openaev']);
  });

  it('should read the sub-source and the name on each message, the definition keeping the name it was first filed with', async () => {
    const [first, second] = [await asset(), await asset()];
    await db.insert(cves).values({ id: uuidv7(), tenantId, cveId: 'CVE-2026-0101' });
    const [osh, ndr, seg, siem] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR'), await capabilityIdOf('SEG'), await capabilityIdOf('SIEM')];
    await scoped().createMappingRule(ruleInput('Nuclei', ndr, { subSource: 'nuclei' }));
    await scoped().createMappingRule(ruleInput('Nmap', seg, { subSource: 'nmap' }));
    await scoped().createMappingRule(ruleInput('First name', osh, { name: { match: 'exact', value: 'Heap overflow in the parser' } }));
    await scoped().createMappingRule(ruleInput('Second name', siem, { name: { match: 'exact', value: 'Parser memory corruption' } }));
    const cve = (id: string, assetId: string, name: string, subSource: string): ObservationMessage => {
      minute += 1;
      const message = cveMessage({ id, assetId, observedAt: new Date(Date.UTC(2026, 11, 1, 0, minute)), cve: 'CVE-2026-0101' });
      return { ...message, subject: { ...message.subject, name }, subSource };
    };

    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [cve('obs-a', first, 'Heap overflow in the parser', 'nuclei')]);
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [cve('obs-b', second, 'Parser memory corruption', 'nmap')]);
    const [definition] = await db.select({ id: findingDefinitions.id, name: findingDefinitions.name }).from(findingDefinitions)
      .where(and(eq(findingDefinitions.tenantId, tenantId), eq(findingDefinitions.identifier, 'CVE-2026-0101')));

    expect(definition.name).toBe('Heap overflow in the parser');
    expect(await valuesOf(definition.id)).toEqual(['rule:NDR', 'rule:OSH', 'rule:SEG', 'rule:SIEM']);
    const ruleOf = async (observationId: string) => (await db.execute<{ rule: string }>(sql`
      SELECT x.rule_name AS rule FROM observation_rule_effects x JOIN asset_evidence_sources s ON s.id = x.asset_evidence_source_id
      WHERE s.source_finding_id = ${observationId} ORDER BY x.rule_name`)).rows.map((row) => row.rule);
    expect(await ruleOf('obs-a')).toEqual(['First name', 'Nuclei']);
    expect(await ruleOf('obs-b')).toEqual(['Nmap', 'Second name']);
  });

  it('should refuse a rule write that waits on a sync past the bound, write nothing, and let the syncs queued behind it through', async () => {
    const assetId = await asset();
    await openaev('obs-1', assetId, SMB);
    const definitionId = await definitionOf('smb signing not required');
    const [osh, ndr] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR')];
    const input = ruleInput('SMB', ndr, { source: 'openaev', name: { match: 'regex', value: '^smb' } });
    const { id } = await scoped().createMappingRule(input);
    const waitingOnTheRuleLock = async () => (await db.execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_locks WHERE locktype = 'advisory' AND classid = 1568 AND NOT granted`)).rows[0].waiting;

    await db.transaction(async (sync) => {
      await sync.execute(sql`SELECT pg_advisory_xact_lock_shared(1568, hashtext(${tenantId}))`);
      const started = Date.now();
      const edit = scoped().updateMappingRule(id, { ...input, controls: [{ capabilityId: osh, measures: false, reach: null }] })
        .then(() => null, (error: unknown) => ({ error, at: Date.now() }));
      await expect.poll(waitingOnTheRuleLock, { interval: 20, timeout: 5000 }).toBe(1);
      const queued = openaev('obs-2', await asset(), SMB_V1).then(() => Date.now());

      const { error, at } = (await edit) ?? { error: null, at: Number.POSITIVE_INFINITY };
      const syncedAt = await queued;
      expect(error).toBeInstanceOf(MappingRulesBusyError);
      expect(at - started).toBeLessThan(7000);
      expect(syncedAt - at).toBeLessThan(2000);
    });

    const [rule] = (await scoped().listMeasurementRulesWithMatches()).filter((row) => row.id === id);
    expect(rule.controls.map((control) => control.capabilityId)).toEqual([ndr]);
    expect(await valuesOf(definitionId)).toEqual([]);
    expect(await valuesOf(await definitionOf('smb v1 enabled'))).toEqual(['rule:NDR']);
  });

  it('should not deadlock a sync holding the lock, a sync holding its rows and a rule write queued between them', async () => {
    const assetId = await asset();
    await openaev('obs-lo', assetId, SMB);
    await openaev('obs-hi', assetId, SMB_V1);
    const sourceOf = async (identifier: string) => (await db.execute<{ id: string }>(sql`
      SELECT s.id FROM asset_evidence_sources s JOIN asset_evidence e ON e.id = s.asset_evidence_id
      JOIN finding_definitions d ON d.id = e.definition_id WHERE d.identifier = ${identifier}`)).rows[0].id;
    const [lowSource, highSource] = [await sourceOf('smb signing not required'), await sourceOf('smb v1 enabled')];
    const [osh, ndr] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR')];
    const input = ruleInput('SMB', ndr, { source: 'openaev', name: { match: 'regex', value: '^smb' } }, { mode: 'replace' });
    const { id } = await scoped().createMappingRule(input);
    const effect = (sourceId: string) => sql`
      INSERT INTO asset_evidence_source_effects (id, tenant_id, asset_evidence_source_id, capability_id) VALUES (${uuidv7()}, ${tenantId}, ${sourceId}, ${osh})`;
    const waiting = async (locktype: string) => (await db.execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_locks WHERE locktype = ${locktype} AND NOT granted`)).rows[0].waiting;
    const [rowLocked, lockHeld, go] = [gate(), gate(), gate()];
    const started = Date.now();

    // S2 holds the low observation's row without the lock, S1 holds the lock and waits on that row.
    const s2 = db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1 FROM asset_evidence_sources WHERE id = ${lowSource} FOR UPDATE`);
      rowLocked.open();
      await go.opened;
      await tx.execute(effect(lowSource));
    });
    const s1 = db.transaction(async (tx) => {
      await rowLocked.opened;
      await tx.execute(effect(highSource));
      lockHeld.open();
      await tx.execute(sql`UPDATE asset_evidence_sources SET status = status WHERE id = ${lowSource}`);
    });
    await lockHeld.opened;
    await expect.poll(() => waiting('transactionid'), { interval: 20, timeout: 5000 }).toBe(1);
    const edit = scoped().updateMappingRule(id, { ...input, controls: [{ capabilityId: osh, measures: false, reach: null }] });
    await expect.poll(() => waiting('advisory'), { interval: 20, timeout: 5000 }).toBe(1);
    go.open();

    const [first, second, rule] = await Promise.allSettled([s1, s2, edit]);
    expect([first.status, second.status]).toEqual(['fulfilled', 'fulfilled']);
    expect(rule.status === 'fulfilled' || rule.reason instanceof MappingRulesBusyError).toBe(true);
    expect(Date.now() - started).toBeLessThan(7000);
  });

  it('should refuse a preview, and leave the list uncounted, when the definitions cannot be read in time', async () => {
    const assetId = await asset();
    await openaev('obs-1', assetId, SMB);
    const ndr = await capabilityIdOf('NDR');
    await scoped().createMappingRule(ruleInput('SMB', ndr, { name: { match: 'regex', value: '^smb' } }));

    await db.transaction(async (holder) => {
      await holder.execute(sql`LOCK TABLE asset_evidence IN ACCESS EXCLUSIVE MODE`);
      const [preview, list] = await Promise.allSettled([
        scoped().previewMappingRule(condition({ name: { match: 'regex', value: '^smb' } }), 10, 'add'),
        scoped().listMeasurementRulesWithMatches(),
      ]);
      expect(preview.status === 'rejected' && preview.reason instanceof MappingRuleTooSlowError).toBe(true);
      expect(list.status === 'fulfilled' && list.value.every((rule) => rule.matchCount === null)).toBe(true);
    });

    expect((await scoped().listMeasurementRulesWithMatches()).find((rule) => rule.name === 'SMB')?.matchCount).toBe(1);
  });
});
