import type { EventOrigin, ObservationMessage } from '@app/module';
import {
  assetEvidence,
  assetEvidenceSources,
  controlCapabilities,
  controlValidationRepository,
  crqIndicatorsRepository,
  definitionsDecidingControls,
  findingDefinitions,
  OBSERVATION_MESSAGE_VERSION,
  TLS_PQC_CHECK_CODES,
} from '@app/module';
import { and, eq } from 'drizzle-orm';
import { fastify } from 'fastify';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createObservationsRouteDeps } from '@app/back/src/features/observations-api/observations-deps';
import { OBSERVATIONS_PATH, registerObservationsRoutes } from '@app/back/src/features/observations-api/observations-routes';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, tlsPqcMessage, weaknessMessage } from '../../helpers/finding-messages';
import { ruleInput } from '../../helpers/mapping-rules';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const DAY_MS = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

const answersSchema = z.object({ answers: z.array(z.record(z.string(), z.unknown())) });

describe('A control\'s verdict on an asset, read from the mapping and the observations', () => {
  let tenantId: string;
  let adminId: string;
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let server: ReturnType<typeof fastify>;

  const admin = () => services.withOrigin(adminOrigin);
  const context = () => repositoryContextOf(db, adminOrigin);

  const capabilityIdOf = async (externalId: string): Promise<string> =>
    (await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, externalId)))[0].id;

  const asset = async (): Promise<string> => {
    const id = uuidv7();
    await admin().supportingAssets.createSupportingAsset({ id, name: `Host ${id.slice(-6)}`, description: null, ownerId: null, exposure: 'internal', categoryId: 'host' });
    return id;
  };

  const openaev = (messages: ReadonlyArray<ObservationMessage>) => fileObservations(services.withOrigin(connectorOrigin), connectorId, messages);

  /** The asset's result for the control, as every reader of the verdict takes it, with the observation behind it. */
  const verdictOf = async (assetId: string, capabilityExternalId: string, freshSince: Date | null = null) =>
    (await crqIndicatorsRepository.findLatestCheckVerdictsOfAssets(context(), [assetId], capabilityExternalId, freshSince))
      .map(({ verdict, expired, finding }) => ({ verdict, expired, kind: finding.kind, port: finding.port }));

  /** The estate's failing assets per control, as `control:assets`. */
  const failingCounts = async (freshSince: Date | null = null) => {
    const counts = await crqIndicatorsRepository.findMisconfiguredAssetCounts(context(), tenantId, { mode: 'open' }, freshSince);
    const externalIds = new Map((await db.select({ id: controlCapabilities.id, externalId: controlCapabilities.externalId }).from(controlCapabilities)).map((row) => [row.id, row.externalId]));
    return counts.map((row) => `${externalIds.get(row.capabilityId)}:${row.assets}`).sort();
  };

  const protectionOf = async (assetId: string, capabilityExternalId: string) =>
    (await admin().controlValidation.getAssetProtectingControls(assetId, null)).controls.find((control) => control.externalId === capabilityExternalId);

  const protectedBy = async (assetId: string, capabilityExternalId: string) => (await protectionOf(assetId, capabilityExternalId))?.result;

  const evidenceOf = async (assetId: string, identifier: string): Promise<string> =>
    (await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .innerJoin(findingDefinitions, eq(findingDefinitions.id, assetEvidence.definitionId))
      .where(and(eq(assetEvidence.supportingAssetId, assetId), eq(findingDefinitions.identifier, identifier))))[0].id;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    ({ tenantId, origin: adminOrigin } = setup);
    adminId = setup.origin.userId;
    const serviceAccountId = uuidv7();
    await admin().serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await admin().integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    connectorId = (await services.withOrigin(connectorOrigin).integrationSettings.getConnectorId('openaev'))!;
    server = fastify();
    registerObservationsRoutes(server, createObservationsRouteDeps(db, () => undefined));
    await server.ready();
  });

  it('should count nothing of a finding set aside or resolved', async () => {
    const assetId = await asset();
    await openaev([
      tlsPqcMessage({ id: 'hybrid-443', assetId, observedAt: daysAgo(1), kind: 'no_hybrid_key_exchange', port: 443, failed: true }),
      { ...weaknessMessage({ id: 'smb', assetId, observedAt: daysAgo(1), name: 'SMB signing not required' }), effects: { controls: [{ id: 'OSH' }] } },
    ]);
    expect(await verdictOf(assetId, 'DIT-PQC')).toEqual([{ verdict: 'failed', expired: false, kind: 'no_hybrid_key_exchange', port: 443 }]);
    expect(await failingCounts()).toEqual(['DIT-PQC:1', 'OSH:1']);

    await admin().supportingAssets.dismissEvidence({
      evidenceId: await evidenceOf(assetId, 'hybrid_key_exchange'), dismissalType: 'risk_accepted', reasonCode: 'wont_fix', reason: 'Accepted', changedByUserId: adminId,
    });
    await openaev([{ ...weaknessMessage({ id: 'smb', assetId, observedAt: new Date(), name: 'SMB signing not required', fixed: true }), effects: { controls: [{ id: 'OSH' }] } }]);

    expect(await verdictOf(assetId, 'DIT-PQC')).toEqual([]);
    expect(await verdictOf(assetId, 'OSH')).toEqual([]);
    expect(await failingCounts()).toEqual([]);
    expect(await admin().crqIndicators.getAssetControlVerdict({ supportingAssetId: assetId, capabilityExternalId: 'DIT-PQC' })).toBe('untested');
  });

  it('should age each observation of an expectation on its own against the window, a defect never, and nothing without a window', async () => {
    const [mixed, stale] = [await asset(), await asset()];
    await openaev([
      tlsPqcMessage({ id: 'mixed-hybrid', assetId: mixed, observedAt: daysAgo(40), kind: 'no_hybrid_key_exchange', port: 443, failed: true }),
      tlsPqcMessage({ id: 'mixed-tls13', assetId: mixed, observedAt: daysAgo(1), kind: 'no_tls13', port: 443, failed: false }),
      tlsPqcMessage({ id: 'stale-hybrid', assetId: stale, observedAt: daysAgo(40), kind: 'no_hybrid_key_exchange', port: 443, failed: true }),
      { ...weaknessMessage({ id: 'smb', assetId: stale, observedAt: daysAgo(400), name: 'SMB signing not required' }), effects: { controls: [{ id: 'OSH' }] } },
    ]);
    const verdict = (supportingAssetId: string) => admin().crqIndicators.getAssetControlVerdict({ supportingAssetId, capabilityExternalId: 'DIT-PQC' });

    await admin().crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 30 });
    expect([await verdict(mixed), await verdict(stale)]).toEqual(['passed', 'expired']);
    expect(await verdictOf(stale, 'OSH', daysAgo(30))).toEqual([{ verdict: 'failed', expired: false, kind: 'openaev_weakness', port: null }]);

    await admin().crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: null });
    expect([await verdict(mixed), await verdict(stale)]).toEqual(['failed', 'failed']);
  });

  it('should drop from the engine count and from the asset\'s protection a failing expectation past the window, never a defect', async () => {
    const stale = await asset();
    await openaev([
      tlsPqcMessage({ id: 'stale-hybrid', assetId: stale, observedAt: daysAgo(40), kind: 'no_hybrid_key_exchange', port: 443, failed: true }),
      { ...weaknessMessage({ id: 'smb', assetId: stale, observedAt: daysAgo(400), name: 'SMB signing not required' }), effects: { controls: [{ id: 'OSH' }] } },
    ]);

    expect(await failingCounts(daysAgo(30))).toEqual(['OSH:1']);
    expect(await failingCounts()).toEqual(['DIT-PQC:1', 'OSH:1']);

    await admin().crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 30 });
    expect([(await protectionOf(stale, 'DIT-PQC'))?.compliance ?? null, await protectedBy(stale, 'OSH')]).toEqual([null, 'failed']);
    await admin().crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: null });
    expect([await protectedBy(stale, 'DIT-PQC'), (await protectionOf(stale, 'DIT-PQC'))?.compliance]).toEqual(['failed', { held: 0, total: 1 }]);
  });

  it('should read the deciding port from the observation, the worst result winning across the asset\'s findings', async () => {
    const assetId = await asset();
    await openaev([
      tlsPqcMessage({ id: 'hybrid-443', assetId, observedAt: daysAgo(1), kind: 'no_hybrid_key_exchange', port: 443, failed: false }),
      tlsPqcMessage({ id: 'hybrid-8443', assetId, observedAt: daysAgo(2), kind: 'no_hybrid_key_exchange', port: 8443, failed: true }),
      tlsPqcMessage({ id: 'tls13-443', assetId, observedAt: new Date(), kind: 'no_tls13', port: 443, failed: false }),
    ]);
    expect(await verdictOf(assetId, 'DIT-PQC')).toEqual([{ verdict: 'failed', expired: false, kind: 'no_hybrid_key_exchange', port: 8443 }]);

    const failing = (await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources)
      .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceSources.assetEvidenceId))
      .where(and(eq(assetEvidence.supportingAssetId, assetId), eq(assetEvidenceSources.locationPort, 8443))))[0].id;
    await db.update(assetEvidenceSources).set({ locationPort: 9443 }).where(eq(assetEvidenceSources.id, failing));
    expect(await verdictOf(assetId, 'DIT-PQC')).toEqual([{ verdict: 'failed', expired: false, kind: 'no_hybrid_key_exchange', port: 9443 }]);

    await openaev([tlsPqcMessage({ id: 'hybrid-8443', assetId, observedAt: new Date(), kind: 'no_hybrid_key_exchange', port: 8443, failed: false })]);
    expect((await verdictOf(assetId, 'DIT-PQC')).map((row) => row.verdict)).toEqual(['passed']);
  });

  it('should lower the control an external connector\'s misconfiguration maps by its message, until the connector says it is fixed', async () => {
    const assetId = await asset();
    const { plainToken } = await admin().findingSources.registerOutsideSource({ sourceType: 'acme', closesItself: true });
    const post = async (status: 'open' | 'fixed', observedAt: Date) => answersSchema.parse((await server.inject({
      method: 'POST',
      url: OBSERVATIONS_PATH,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${plainToken}` },
      payload: JSON.stringify({ messages: [{
        version: OBSERVATION_MESSAGE_VERSION, id: 'w-1', observedAt, asset: { assetId }, kind: 'misconfiguration', subject: { code: 'SMB-SIGNING-OFF' }, status, effects: { controls: [{ id: 'OSH' }] },
      }] }),
    })).json()).answers;

    expect(await post('open', daysAgo(1))).toEqual([expect.objectContaining({ id: 'w-1', outcome: 'accepted' })]);
    expect(await verdictOf(assetId, 'OSH')).toEqual([{ verdict: 'failed', expired: false, kind: 'outside_weakness', port: null }]);
    expect(await failingCounts()).toEqual(['OSH:1']);
    expect(await protectedBy(assetId, 'OSH')).toBe('failed');

    await post('fixed', new Date());
    expect(await verdictOf(assetId, 'OSH')).toEqual([]);
    expect(await failingCounts()).toEqual([]);
  });

  it('should move the control a replace rule names in place of the source\'s from the next message, and bring the source\'s back with the message after its disabling', async () => {
    const assetId = await asset();
    const smb = (days: number) => openaev([{ ...weaknessMessage({ id: 'smb', assetId, observedAt: daysAgo(days), name: 'SMB signing not required' }), effects: { controls: [{ id: 'OSH' }] } }]);
    await smb(3);
    expect(await failingCounts()).toEqual(['OSH:1']);

    const { id } = await admin().controlPoints.createMappingRule(ruleInput(
      'SMB is a network matter', await capabilityIdOf('NDR'), { source: 'openaev', name: { match: 'exact', value: 'SMB signing not required' } }, { mode: 'replace' },
    ));
    expect(await failingCounts()).toEqual(['OSH:1']);
    await smb(2);
    expect(await failingCounts()).toEqual(['NDR:1']);
    expect(await verdictOf(assetId, 'OSH')).toEqual([]);
    expect([await protectedBy(assetId, 'NDR'), await protectedBy(assetId, 'OSH')]).toEqual(['failed', 'untested']);

    await admin().controlPoints.setMeasurementRuleEnabled(id, false);
    expect(await failingCounts()).toEqual(['NDR:1']);
    await smb(1);
    expect(await failingCounts()).toEqual(['OSH:1']);
    expect(await verdictOf(assetId, 'NDR')).toEqual([]);
  });

  it('should count a rule on a source, a sub-source, a code or a name as it counts one on what an expectation tests', async () => {
    const [named, coded, nuclei, checked] = [await asset(), await asset(), await asset(), await asset()];
    const rule = async (name: string, externalId: string, parts: Parameters<typeof ruleInput>[2]) =>
      admin().controlPoints.createMappingRule(ruleInput(name, await capabilityIdOf(externalId), parts));

    await rule('By name', 'OSH', { name: { match: 'exact', value: 'directory listing' } });
    await rule('By code', 'NDR', { kind: 'misconfiguration', code: { match: 'exact', value: 'RDP-OPEN' } });
    await rule('By sub-source', 'PATCH', { subSource: 'nuclei' });
    await rule('By source', 'SEG', { source: 'openaev', kind: 'misconfiguration' });
    await rule('By what it tests', 'EDR', { kind: 'compliance_check', code: { match: 'exact', value: TLS_PQC_CHECK_CODES.no_hybrid_key_exchange } });
    await openaev([
      weaknessMessage({ id: 'listing', assetId: named, observedAt: daysAgo(1), name: 'Directory listing' }),
      { ...weaknessMessage({ id: 'rdp', assetId: coded, observedAt: daysAgo(1), name: 'RDP' }), subject: { code: 'RDP-OPEN', name: 'RDP' } },
      { ...weaknessMessage({ id: 'redirect', assetId: nuclei, observedAt: daysAgo(1), name: 'Open redirect' }), subSource: 'nuclei' },
      tlsPqcMessage({ id: 'hybrid', assetId: checked, observedAt: daysAgo(1), kind: 'no_hybrid_key_exchange', port: 443, failed: true }),
    ]);

    expect(await failingCounts()).toEqual(['DIT-PQC:1', 'EDR:1', 'NDR:1', 'OSH:1', 'PATCH:1', 'SEG:3']);
    expect(await verdictOf(named, 'OSH')).toEqual([{ verdict: 'failed', expired: false, kind: 'openaev_weakness', port: null }]);
    expect(await verdictOf(checked, 'EDR')).toEqual([{ verdict: 'failed', expired: false, kind: 'no_hybrid_key_exchange', port: 443 }]);
    expect([await protectedBy(coded, 'NDR'), await protectedBy(nuclei, 'PATCH'), await protectedBy(nuclei, 'SEG')]).toEqual(['failed', 'failed', 'failed']);
  });

  it('should count once on the asset\'s protection a finding two source findings observe, the failing observation winning', async () => {
    const assetId = await asset();
    await openaev([
      { ...weaknessMessage({ id: 'smb-a', assetId, observedAt: daysAgo(2), name: 'SMB signing not required' }), effects: { controls: [{ id: 'OSH' }] } },
      { ...weaknessMessage({ id: 'smb-b', assetId, observedAt: daysAgo(1), name: 'SMB signing not required' }), effects: { controls: [{ id: 'OSH' }] } },
      tlsPqcMessage({ id: 'hybrid-a', assetId, observedAt: daysAgo(2), kind: 'no_hybrid_key_exchange', port: 443, failed: true }),
      tlsPqcMessage({ id: 'hybrid-b', assetId, observedAt: daysAgo(1), kind: 'no_hybrid_key_exchange', port: 443, failed: false }),
    ]);
    expect(await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId))).toHaveLength(2);
    expect(await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources)).toHaveLength(4);

    expect(await protectionOf(assetId, 'OSH')).toEqual(expect.objectContaining({ result: 'failed', defectCount: 1 }));
    expect(await protectionOf(assetId, 'DIT-PQC')).toEqual(expect.objectContaining({ result: 'failed', compliance: { held: 0, total: 1 } }));
  });

  it('should list what a misconfiguration counts against from its definition\'s mapping, a replace rule taking the source\'s place', async () => {
    const assetId = await asset();
    const smbMessage = (days: number) => ({ ...weaknessMessage({ id: 'smb', assetId, observedAt: daysAgo(days), name: 'SMB signing not required' }), effects: { controls: [{ id: 'OSH' as const }] } });
    await openaev([smbMessage(3), tlsPqcMessage({ id: 'hybrid', assetId, observedAt: daysAgo(1), kind: 'no_hybrid_key_exchange', port: 443, failed: true })]);
    const targetsOf = async (check: 'openaev-weakness' | 'tls-pqc', kind: 'openaev_weakness' | 'no_hybrid_key_exchange', detail: string | null) =>
      (await admin().controlPoints.getMisconfigurationTargets({ check, kind, detail }))
        .map((target) => ({ control: target.capability.externalId, measured: target.measured, origins: target.origins.map((origin) => origin.ruleName ?? origin.source) }));
    const smb = () => targetsOf('openaev-weakness', 'openaev_weakness', 'SMB signing not required');

    expect(await smb()).toEqual([{ control: 'OSH', measured: false, origins: ['openaev'] }]);
    expect((await targetsOf('tls-pqc', 'no_hybrid_key_exchange', null)).find((target) => target.control === 'DIT-PQC')?.measured).toBe(true);
    expect(await targetsOf('openaev-weakness', 'openaev_weakness', null)).toEqual([]);

    const { id } = await admin().controlPoints.createMappingRule(ruleInput(
      'SMB is a network matter', await capabilityIdOf('NDR'), { source: 'openaev', name: { match: 'exact', value: 'SMB signing not required' } }, { mode: 'replace' },
    ));
    await openaev([smbMessage(2)]);
    expect(await smb()).toEqual([{ control: 'NDR', measured: false, origins: ['SMB is a network matter'] }]);

    await admin().controlPoints.setMeasurementRuleEnabled(id, false);
    await openaev([smbMessage(1)]);
    expect(await smb()).toEqual([{ control: 'OSH', measured: false, origins: ['openaev'] }]);
  });

  it('should read only its own tenant\'s mapping, observations and counts where another tenant holds the same definition and mapping', async () => {
    const assetId = await asset();
    await openaev([{ ...weaknessMessage({ id: 'smb', assetId, observedAt: daysAgo(1), name: 'SMB signing not required' }), effects: { controls: [{ id: 'OSH' }] } }]);
    const own = { tenantId, origin: adminOrigin, assetId };

    const other = await createTenantWithAdmin(services);
    const otherAdmin = services.withOrigin(other.origin);
    const otherAssetId = uuidv7();
    await otherAdmin.supportingAssets.createSupportingAsset({ id: otherAssetId, name: 'Other host', description: null, ownerId: null, exposure: 'internal', categoryId: 'host' });
    const otherBot = uuidv7();
    await otherAdmin.serviceAccounts.createServiceAccount({ id: otherBot, name: 'openaev bot' });
    await otherAdmin.integrationSettings.configureIntegration('openaev', otherBot);
    const otherConnector: EventOrigin = { type: 'connector', serviceAccountId: otherBot, tenantId: other.tenantId };
    const otherConnectorId = (await services.withOrigin(otherConnector).integrationSettings.getConnectorId('openaev'))!;
    await fileObservations(services.withOrigin(otherConnector), otherConnectorId, [
      { ...weaknessMessage({ id: 'smb', assetId: otherAssetId, observedAt: daysAgo(1), name: 'SMB signing not required' }), effects: { controls: [{ id: 'OSH' }] } },
    ]);

    const definitionsOf = async (origin: EventOrigin) => (await definitionsDecidingControls(repositoryContextOf(db, origin))).map((row) => row.id);
    const definitionOf = async (supportingAssetId: string) =>
      (await db.select({ id: assetEvidence.definitionId }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, supportingAssetId)))[0].id;
    const [ownDefinition, otherDefinition] = [await definitionOf(own.assetId), await definitionOf(otherAssetId)];
    expect(ownDefinition).not.toBe(otherDefinition);

    expect(await definitionsOf(own.origin)).toEqual([ownDefinition]);
    expect(await definitionsOf(other.origin)).toEqual([otherDefinition]);
    const observationsOf = async (origin: EventOrigin, supportingAssetId: string) =>
      (await controlValidationRepository.findAssetControlObservations(repositoryContextOf(db, origin), supportingAssetId)).map((row) => row.supportingAssetId);
    expect([await observationsOf(own.origin, own.assetId), await observationsOf(own.origin, otherAssetId)]).toEqual([[own.assetId], []]);
    expect([await observationsOf(other.origin, otherAssetId), await observationsOf(other.origin, own.assetId)]).toEqual([[otherAssetId], []]);
    const countsOf = async (origin: EventOrigin, tenant: string) =>
      (await crqIndicatorsRepository.findMisconfiguredAssetCounts(repositoryContextOf(db, origin), tenant, { mode: 'open' }, null)).map((row) => row.assets);
    expect([await countsOf(own.origin, own.tenantId), await countsOf(own.origin, other.tenantId)]).toEqual([[1], []]);
    expect(await countsOf(other.origin, other.tenantId)).toEqual([1]);
  });
});
