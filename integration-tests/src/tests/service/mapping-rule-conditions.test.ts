import type { EventOrigin, ObservationMessage } from '@app/module';
import {
  assetEvidenceSources,
  controlCapabilities,
  findingDefinitionMappingChanges,
  findingDefinitionMappings,
  findingDefinitions,
  MeasurementRuleRefusedError,
} from '@app/module';
import { and, asc, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, weaknessMessage } from '../../helpers/finding-messages';
import { condition, ruleInput } from '../../helpers/mapping-rules';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const SMB = 'SMB signing not required';
const SMB_V1 = 'SMB v1 enabled';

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
    await openaev('obs-1', first, SMB);
    await openaev('obs-2', second, SMB);
    await xtmOne('push-1', first, SMB_V1);
    const [smb, smbV1] = [await definitionOf('smb signing not required'), await definitionOf('smb v1 enabled')];
    const [osh, ndr, seg] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR'), await capabilityIdOf('SEG')];

    await scoped().createMappingRule(ruleInput('OpenAEV SMB', osh, { source: 'openaev', name: { match: 'regex', value: '^smb' } }));
    await scoped().createMappingRule(ruleInput('SMB signing', ndr, { name: { match: 'exact', value: '  smb   SIGNING not REQUIRED ' } }));
    await scoped().createMappingRule(ruleInput('SMB v1', seg, { kind: 'misconfiguration', code: { match: 'exact', value: 'SMB V1 enabled' } }));

    expect(await valuesOf(smb)).toEqual(['rule:NDR', 'rule:OSH']);
    expect(await valuesOf(smbV1)).toEqual(['rule:SEG']);
  });

  it('should refuse a rule with no condition, or with a regular expression that does not compile, before writing anything', async () => {
    const osh = await capabilityIdOf('OSH');
    const before = await scoped().listMeasurementRules();

    await expect(scoped().createMappingRule(ruleInput('Nothing', osh, {}))).rejects.toBeInstanceOf(MeasurementRuleRefusedError);
    await expect(scoped().createMappingRule(ruleInput('Broken', osh, { name: { match: 'regex', value: 'smb (' } }))).rejects.toBeInstanceOf(MeasurementRuleRefusedError);
    await expect(scoped().previewMappingRule(condition({ code: { match: 'regex', value: '[' } }), 10)).rejects.toBeInstanceOf(MeasurementRuleRefusedError);

    expect(await scoped().listMeasurementRules()).toHaveLength(before.length);
  });

  it('should hold a source condition through any observation of the source, closed or not, and map a definition the source reaches after the rule', async () => {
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

    expect(await valuesOf(definitionId)).toEqual(['rule:OSH']);
    expect(await changesOf(definitionId)).toEqual(['added:definition_filed']);
  });

  it('should add to what a source says in add mode, and in replace mode drop it, log it and bring it back on disable, edit and delete', async () => {
    const assetId = await asset();
    await openaev('obs-1', assetId, SMB, { effects: { controls: [{ id: 'OSH' }] } });
    const definitionId = await definitionOf('smb signing not required');
    const ndr = await capabilityIdOf('NDR');
    const input = ruleInput('SMB is a network matter', ndr, { source: 'openaev', name: { match: 'exact', value: SMB } }, { mode: 'replace' });

    const added = await scoped().createMappingRule({ ...input, mode: 'add' });
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'rule:NDR']);
    await scoped().deleteMeasurementRules([added.id]);

    const { id } = await scoped().createMappingRule(input);
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);
    await openaev('obs-1', assetId, SMB, { effects: { controls: [{ id: 'OSH' }, { id: 'SEG' }] } });
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);

    await scoped().setMeasurementRuleEnabled(id, false);
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'openaev:SEG']);
    await scoped().setMeasurementRuleEnabled(id, true);
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);
    await scoped().updateMappingRule(id, { ...input, condition: condition({ source: 'openaev', name: { match: 'exact', value: 'RDP exposed' } }) });
    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'openaev:SEG']);
    await scoped().updateMappingRule(id, input);
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR']);
    await scoped().deleteMeasurementRules([id]);

    expect(await valuesOf(definitionId)).toEqual(['openaev:OSH', 'openaev:SEG']);
    expect((await changesOf(definitionId)).filter((line) => line.endsWith(':openaev'))).toEqual([
      'added:source_asserted:openaev',
      'fell:rule_replaces_sources:openaev',
      'added:rule_disabled:openaev', 'added:rule_disabled:openaev',
      'fell:rule_replaces_sources:openaev', 'fell:rule_replaces_sources:openaev',
      'added:rule_edited:openaev', 'added:rule_edited:openaev',
      'fell:rule_replaces_sources:openaev', 'fell:rule_replaces_sources:openaev',
      'added:rule_deleted:openaev', 'added:rule_deleted:openaev',
    ]);
  });

  it('should save one rule naming several controls as one row, map each, and switch and delete them together', async () => {
    const assetId = await asset();
    await openaev('obs-1', assetId, SMB);
    const definitionId = await definitionOf('smb signing not required');
    const [osh, ndr] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR')];

    const { id } = await scoped().createMappingRule({
      ...ruleInput('SMB everywhere', osh, { name: { match: 'regex', value: 'smb' } }),
      controls: [{ capabilityId: osh, measures: false, reach: null }, { capabilityId: ndr, measures: false, reach: null }],
    });
    const listed = (await scoped().listMeasurementRulesWithMatches()).filter((rule) => rule.name === 'SMB everywhere');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id, matchCount: 1, mode: 'add' });
    expect(listed[0]!.controls.map((control) => control.capabilityId).sort()).toEqual([osh, ndr].sort());
    expect(await valuesOf(definitionId)).toEqual(['rule:NDR', 'rule:OSH']);

    await scoped().setMeasurementRuleEnabled(id, false);
    expect(await valuesOf(definitionId)).toEqual([]);
    await scoped().setMeasurementRuleEnabled(id, true);
    await scoped().deleteMeasurementRules([id]);

    expect(await valuesOf(definitionId)).toEqual([]);
    expect((await scoped().listMeasurementRules()).filter((rule) => rule.name === 'SMB everywhere')).toEqual([]);
  });

  it('should let a sync and a rule edit on the same definitions run one after the other, never into a deadlock', async () => {
    const assetId = await asset();
    await openaev('obs-lo', assetId, SMB);
    await openaev('obs-hi', assetId, SMB_V1);
    const [low, high] = [await definitionOf('smb signing not required'), await definitionOf('smb v1 enabled')].sort();
    const sourceOf = async (definitionId: string) => (await db.execute<{ id: string }>(sql`
      SELECT s.id FROM asset_evidence_sources s JOIN asset_evidence e ON e.id = s.asset_evidence_id WHERE e.definition_id = ${definitionId}`)).rows[0]!.id;
    const [lowSource, highSource] = [await sourceOf(low!), await sourceOf(high!)];
    const [osh, ndr] = [await capabilityIdOf('OSH'), await capabilityIdOf('NDR')];
    const input = ruleInput('SMB', ndr, { source: 'openaev', name: { match: 'regex', value: '^smb' } }, { mode: 'replace' });
    const { id } = await scoped().createMappingRule(input);
    const effect = (sourceId: string) => sql`
      INSERT INTO asset_evidence_source_effects (id, tenant_id, asset_evidence_source_id, capability_id) VALUES (${uuidv7()}, ${tenantId}, ${sourceId}, ${osh})`;
    const waitingOnTheRuleLock = async () => (await db.execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_locks WHERE locktype = 'advisory' AND classid = 1568 AND NOT granted`)).rows[0]!.waiting;

    let edit: Promise<void> | undefined;
    await db.transaction(async (sync) => {
      await sync.execute(effect(highSource));
      edit = scoped().updateMappingRule(id, { ...input, controls: [{ capabilityId: ndr, measures: false, reach: null }, { capabilityId: osh, measures: false, reach: null }] });
      await expect.poll(waitingOnTheRuleLock, { interval: 20, timeout: 5000 }).toBe(1);
      await sync.execute(effect(lowSource));
    });
    await edit;

    expect(await valuesOf(low!)).toEqual(['rule:NDR', 'rule:OSH']);
    expect(await valuesOf(high!)).toEqual(['rule:NDR', 'rule:OSH']);
  });
});
