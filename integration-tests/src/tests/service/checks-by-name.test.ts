import type { EventOrigin, ObservationMessage } from '@app/module';
import { assetEvidence, assetEvidenceSources, findingDefinitions, OBSERVATION_MESSAGE_VERSION, portMetadata } from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, testingConnectorOf } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const minutesAgo = (minutes: number): Date => new Date(Date.now() - minutes * 60_000);

/** A compliance check on one asset, from any tool: what it checks, filed under its name. */
const checkMessage = (fixture: {
  id: string,
  assetId: string,
  name: string,
  code?: string,
  result: 'pass' | 'fail',
  controls?: Array<{ control: string, reach?: number }>,
  standards?: Array<{ name: string, id: string, version?: string | null }>,
  port?: number,
  observedAt?: Date,
}): ObservationMessage => ({
  version: OBSERVATION_MESSAGE_VERSION,
  id: fixture.id,
  observedAt: fixture.observedAt ?? minutesAgo(5),
  asset: { assetId: fixture.assetId },
  kind: 'compliance_check',
  status: 'open',
  subject: { name: fixture.name, ...(fixture.code === undefined ? {} : { code: fixture.code }) },
  result: fixture.result,
  ...(fixture.controls === undefined && fixture.standards === undefined ? {} : { compliance: { controls: fixture.controls, standards: fixture.standards } }),
  ...(fixture.port === undefined ? {} : { metadata: [portMetadata(fixture.port)] }),
});

describe('a compliance check recognised by its name', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let assetId: string;
  let openaevId: string;
  let acme: { origin: EventOrigin, source: { id: string, sourceType: string, closesItself: boolean } };

  const scoped = () => services.withOrigin(adminOrigin);
  const fromAcme = async (messages: Array<ObservationMessage>) =>
    services.withOrigin(acme.origin).supportingAssets.applyOutsideMessages(acme.source, messages);

  const findingsOf = () => db
    .select({ id: assetEvidence.id, checkName: assetEvidence.checkName, state: assetEvidence.currentState, definitionId: assetEvidence.definitionId })
    .from(assetEvidence)
    .where(eq(assetEvidence.tenantId, tenantId));

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    assetId = uuidv7();
    await scoped().supportingAssets.createSupportingAsset({ id: assetId, name: 'portal', description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host' });
    openaevId = await testingConnectorOf(services, adminOrigin);
    const registered = await scoped().findingSources.registerOutsideSource({ sourceType: 'acme', closesItself: true });
    acme = {
      origin: { type: 'connector', serviceAccountId: registered.serviceAccountId, tenantId },
      source: { id: registered.id, sourceType: 'acme', closesItself: true },
    };
  });

  it('should file two tools naming a check alike on one finding, its first code kept as a label', async () => {
    await fileObservations(scoped(), openaevId, [checkMessage({ id: 'oaev:portal:443', assetId, name: 'TLS 1.3 supported', code: 'tls13_supported', result: 'pass' })]);
    const [answer] = await fromAcme([checkMessage({ id: 'acme:portal', assetId, name: ' tls  1.3 SUPPORTED', code: 'CIS-9.1.1', result: 'pass' })]);

    expect(answer.answer).toEqual({ outcome: 'accepted' });
    const [finding, ...others] = await findingsOf();
    expect(others).toEqual([]);
    expect(finding).toMatchObject({ checkName: 'tls 1.3 supported' });
    expect(await db.select({ identifier: findingDefinitions.identifier, code: findingDefinitions.code, name: findingDefinitions.name, kind: findingDefinitions.kind })
      .from(findingDefinitions).where(eq(findingDefinitions.id, finding.definitionId)))
      .toEqual([{ identifier: 'tls 1.3 supported', code: 'tls13_supported', name: 'TLS 1.3 supported', kind: 'compliance_check' }]);
    expect(await db.select({ source: assetEvidenceSources.source }).from(assetEvidenceSources).where(eq(assetEvidenceSources.assetEvidenceId, finding.id)))
      .toHaveLength(2);
  });

  it('should keep two ports of one asset as one finding with two observations, the worst result winning', async () => {
    await fileObservations(scoped(), openaevId, [
      checkMessage({ id: 'oaev:portal:443', assetId, name: 'Hybrid key exchange', result: 'pass', port: 443 }),
      checkMessage({ id: 'oaev:portal:8443', assetId, name: 'Hybrid key exchange', result: 'fail', port: 8443 }),
    ]);

    const findings = await findingsOf();
    expect(findings).toHaveLength(1);
    expect(findings[0].state).toBe('applicable');
    expect(await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources).where(eq(assetEvidenceSources.assetEvidenceId, findings[0].id))).toHaveLength(2);
  });

  it('should credit only the controls its own observation declares, even under one name', async () => {
    await fileObservations(scoped(), openaevId, [checkMessage({ id: 'oaev:portal', assetId, name: 'Encryption checked', result: 'pass', controls: [{ control: 'DIT-PQC', reach: 0.8 }] })]);
    await fromAcme([checkMessage({ id: 'acme:portal', assetId, name: 'Encryption checked', result: 'fail', controls: [{ control: 'DIT' }] })]);

    const verdictOn = (capabilityExternalId: string) => scoped().crqIndicators.getAssetControlVerdict({ supportingAssetId: assetId, capabilityExternalId });
    expect(await verdictOn('DIT-PQC')).toBe('passed');
    expect(await verdictOn('DIT')).toBe('failed');
  });

  it('should keep the standards a check covers on its observation, and refuse them on another kind', async () => {
    await fileObservations(scoped(), openaevId, [checkMessage({
      id: 'oaev:portal', assetId, name: 'TLS 1.3 supported', result: 'pass',
      standards: [{ name: 'CIS', id: '9.1.1', version: '1.0.0' }, { name: 'STIG', id: 'V-63399' }],
    })]);
    const [finding] = await findingsOf();

    const listed = await scoped().supportingAssets.listEvidenceObservations(finding.id);
    expect(listed?.observations.map((observation) => observation.standards)).toEqual([[
      { name: 'CIS', id: '9.1.1', version: '1.0.0' },
      { name: 'STIG', id: 'V-63399', version: null },
    ]]);
    const [refused] = await fromAcme([{ ...checkMessage({ id: 'acme:cve', assetId, name: 'n', result: 'pass', standards: [{ name: 'CIS', id: '1' }] }), kind: 'misconfiguration', result: undefined }]);
    expect(refused.answer).toEqual({ outcome: 'refused', reason: 'invalid_message' });
  });

  it('should refuse a check named by its code alone', async () => {
    const [answer] = await fromAcme([{ ...checkMessage({ id: 'acme:code-only', assetId, name: 'x', result: 'pass' }), subject: { code: 'tls13_supported' } }]);

    expect(answer.answer).toEqual({ outcome: 'refused', reason: 'subject_missing' });
    expect(await db.select({ id: assetEvidence.id }).from(assetEvidence).where(and(eq(assetEvidence.tenantId, tenantId)))).toEqual([]);
  });
});
