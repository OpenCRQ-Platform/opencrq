import type { EventOrigin, MisconfigurationKind } from '@app/module';
import { assetEvidence, assetEvidenceSourceMetadata, assetEvidenceSources, assetEvidenceVerdicts, supportingAssetSources } from '@app/module';
import type { OpenaevExecutionTrace, OpenaevInjectDetail, OpenaevInjectFinding, OpenaevInjectStatus } from '@app/back/src/features/openaev-sync/openaev-tls-pqc';
import type { OpenaevTlsPqcClient } from '@app/back/src/features/openaev-sync/openaev-tls-pqc-client';
import { openaevLinker } from '@app/back/src/features/openaev-sync/openaev-mapping-utils';
import { OpenaevNotFoundError } from '@app/back/src/features/openaev-sync/openaev-api-client';
import { syncTlsPqcChecks } from '@app/back/src/features/openaev-sync/openaev-tls-pqc-phase';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, tlsPqcCheckRef, tlsPqcKindOfCheckName, tlsPqcMessage } from '../../helpers/finding-messages';
import { definitionMappingState } from '../../helpers/mapping-rules';
import { recordDataChanges } from '../../helpers/replayed-sync';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const page = <T>(content: Array<T>) => ({ content, last: true, totalElements: content.length, totalPages: 1, number: 0, size: 100 });

interface FakeCheck {
  inject: OpenaevInjectDetail,
  findings: Array<OpenaevInjectFinding>,
  /** The traces of the inject, by OpenAEV asset. */
  traces?: Record<string, Array<OpenaevExecutionTrace>>,
  /** The endpoints its structured report names; none for an OpenAEV that exposes no structured output. */
  endpoints?: Array<Record<string, unknown>>,
  /** The date its listing carries; the instant of each read when absent, so that every reading lists it. */
  listedAt?: Date,
  /** The simulation it ran in; an atomic testing when absent. */
  simulation?: { id: string, name: string },
}

/** One OpenAEV tenant holding finished `tls-pqc` atomic testings, with their findings and traces. */
const fakeOpenaev = (checks: Array<FakeCheck>, groups: Record<string, Array<string>> = {}): OpenaevTlsPqcClient => {
  const byId = (injectId: string): FakeCheck => checks.find(({ inject }) => inject.inject_id === injectId)!;
  return {
    searchAtomicTestings: () => Promise.resolve(page(checks.filter(({ simulation }) => simulation === undefined).map((check) => ({
      inject_id: check.inject.inject_id, inject_type: 'openaev_tls_pqc', inject_updated_at: (check.listedAt ?? new Date()).toISOString(),
    })))),
    searchFinishedSimulations: () => Promise.resolve(page(checks.flatMap(({ simulation, listedAt }) => (simulation === undefined ? [] : [{
      exercise_id: simulation.id, exercise_name: simulation.name, exercise_updated_at: (listedAt ?? new Date()).toISOString(),
    }])))),
    searchSimulationInjects: (_tenantId: string, simulationId: string) => Promise.resolve(page(checks
      .filter(({ simulation }) => simulation?.id === simulationId)
      .map(({ inject }) => ({ inject_id: inject.inject_id, inject_type: 'openaev_tls_pqc' })))),
    getSimulation: (_tenantId: string, simulationId: string) => {
      const simulation = checks.find((candidate) => candidate.simulation?.id === simulationId)?.simulation;
      return simulation ? Promise.resolve({ exercise_id: simulation.id, exercise_name: simulation.name }) : Promise.reject(new OpenaevNotFoundError(simulationId));
    },
    getInject: (_tenantId: string, injectId: string) => {
      const found = checks.find(({ inject }) => inject.inject_id === injectId);
      return found ? Promise.resolve(found.inject) : Promise.reject(new OpenaevNotFoundError(injectId));
    },
    injectExists: (_tenantId: string, injectId: string) => Promise.resolve(checks.some(({ inject }) => inject.inject_id === injectId)),
    searchInjectFindings: (_tenantId: string, injectId: string) => Promise.resolve(page(byId(injectId).findings)),
    getAssetExecutionTraces: (_tenantId: string, injectId: string, assetId: string) => Promise.resolve(byId(injectId).traces?.[assetId] ?? []),
    getInjectStatusAllTraces: (_tenantId: string, injectId: string): Promise<OpenaevInjectStatus> => {
      const { endpoints } = byId(injectId);
      return Promise.resolve(endpoints === undefined ? { status_main_traces: [] } : {
        status_main_traces: [{ execution_time: new Date().toISOString(), execution_structured_output: { action_output: JSON.stringify({ endpoints }) } }],
      });
    },
    listAssetGroups: () => Promise.resolve(Object.entries(groups).map(([groupId, assetIds]) => ({
      asset_group_id: groupId, asset_group_name: groupId, asset_group_assets: assetIds, asset_group_dynamic_assets: [],
    }))),
  };
};

const check = (
  injectId: string,
  finishedAt: Date,
  targets: { assets?: Array<string>, groups?: Array<string> },
  findings: Array<OpenaevInjectFinding> = [],
  traces?: Record<string, Array<OpenaevExecutionTrace>>,
  endpoints?: Array<Record<string, unknown>>,
): FakeCheck => ({
  inject: {
    inject_id: injectId,
    inject_exercise: null,
    inject_injector_contract: { injector_contract_injector_type: 'openaev_tls_pqc' },
    inject_status: { status_name: 'SUCCESS', tracking_end_date: finishedAt.toISOString() },
    inject_assets: targets.assets ?? [],
    inject_asset_groups: targets.groups ?? [],
  },
  findings,
  traces,
  endpoints,
});

const NO_HYBRID = 'portal.example:443: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group unknown): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]';
const LEGACY_TLS10 = 'portal.example:443: legacy protocol TLSv1 accepted [legacy protocol]';
const LEGACY_TLS11 = 'portal.example:443: legacy protocol TLSv1.1 accepted [legacy protocol]';
const CA_ON_P256 = 'portal.example:443: CA certificate \'WE2\' uses an ECDSA P-256 key, distrusted by Chrome from 2027-03-15 [CA on P-256]';
const NO_TLS13 = 'portal.example:443: TLS 1.3 not supported [no TLS 1.3]';
const NOT_CHECKED ='portal.example:443: not checked (scan time limit reached) [not checked]';
const HANDSHAKE_FAILED = 'portal.example:443: TLS handshake failed (no answer) [handshake failed]';
const MAIL_NO_HYBRID = 'portal.example:993: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group unknown): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]';

/** A finding as OpenAEV serves it since its findings rework: the injector's line, on one asset. */
const finding = (assetIds: Array<string>, value = NO_HYBRID): OpenaevInjectFinding => ({
  finding_id: uuidv7(),
  finding_type: 'vulnerability',
  finding_value: value,
  finding_asset: assetIds[0] === undefined ? null : { asset_id: assetIds[0] },
});

/** An endpoint of the injector's report: reached, hybrid and on TLS 1.3 unless told otherwise. */
const endpoint = (assetId: string, port: number, overrides: Record<string, unknown> = {}) => ({
  asset_id: assetId, host: 'portal.example', port, reachable: true, hybrid_pqc: true, negotiated_group: 'X25519MLKEM768', accepted_versions: ['TLSv1.3'], certificates: [], ...overrides,
});

const trace = (status: string, message: string): OpenaevExecutionTrace => ({
  execution_status: status, execution_message: message, execution_action: 'EXECUTION', execution_time: new Date().toISOString(),
});
const warning = trace('WARNING', 'portal.example (asset portal): not post-quantum ready (portal.example:443)');
const skipped = trace('WARNING', 'portal: not scanned, no seen IP (target property seen_ip)');

const hoursAgo = (hours: number): Date => new Date(Date.now() - hours * 3_600_000);

describe('OpenAEV tls-pqc checks', () => {
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let tenantId: string;
  let connectorId: string;
  let portalId: string;
  let backofficeId: string;
  let mailId: string;

  const knownAssets = () => new Map([['oaev-portal', portalId], ['oaev-backoffice', backofficeId], ['oaev-mail', mailId]]);

  const sync = async (client: OpenaevTlsPqcClient, inventory: { assetIdMap?: Map<string, string>, ensureInventory?: () => Promise<ReadonlyMap<string, string> | null> } = {}) =>
    syncTlsPqcChecks({
      client,
      svc: services.withOrigin(connectorOrigin),
      connectorId,
      openaevTenantId: 'oaev-tenant',
      linkTo: openaevLinker('https://openaev.test', 'oaev-tenant'),
      assetIdMap: inventory.assetIdMap ?? knownAssets(),
      ensureInventory: inventory.ensureInventory ?? (() => Promise.resolve(null)),
      signal: new AbortController().signal,
      now: () => new Date(),
    });

  /** The rows of one check of an asset: a compliance check by its folded name, a line no check names by its kind. */
  const ofCheck = (supportingAssetId: string, kind: MisconfigurationKind) => {
    const ref = tlsPqcCheckRef(kind);
    return and(eq(assetEvidence.supportingAssetId, supportingAssetId), 'checkName' in ref ? eq(assetEvidence.checkName, ref.checkName) : eq(assetEvidence.misconfigurationKind, kind));
  };

  /** Each port of each check of an asset, as `kind:port state`, by kind then port: applicable while the port's observation is open and exposed. */
  const checksOf = async (supportingAssetId: string) => {
    const rows = await db
      .select({ kind: assetEvidence.misconfigurationKind, checkName: assetEvidence.checkName, port: assetEvidenceSourceMetadata.value, status: assetEvidenceSources.status, isExposed: assetEvidenceSources.isExposed })
      .from(assetEvidenceSources)
      .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceSources.assetEvidenceId))
      .leftJoin(assetEvidenceSourceMetadata, and(eq(assetEvidenceSourceMetadata.assetEvidenceSourceId, assetEvidenceSources.id), eq(assetEvidenceSourceMetadata.label, 'Port')))
      .where(eq(assetEvidence.supportingAssetId, supportingAssetId));
    const portOf = (port: string | null) => (port === null ? Infinity : Number(port));
    return rows
      .map((row) => ({ kind: row.kind ?? tlsPqcKindOfCheckName(row.checkName) ?? '', port: row.port, state: row.status === 'open' && row.isExposed ? 'applicable' : 'dismissed' }))
      .sort((a, b) => (a.kind === b.kind ? portOf(a.port) - portOf(b.port) : (a.kind < b.kind ? -1 : 1)))
      .map(({ kind, port, state }) => `${kind}:${port ?? ''} ${state}`);
  };

  /** The runs of one check of an asset on one port, oldest first. */
  const runsOf = async (supportingAssetId: string, kind: MisconfigurationKind, port: number) => db
    .select({ isExposed: assetEvidenceVerdicts.isExposed })
    .from(assetEvidenceVerdicts)
    .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceVerdicts.assetEvidenceId))
    .innerJoin(assetEvidenceSources, and(
      eq(assetEvidenceSources.assetEvidenceId, assetEvidence.id),
      eq(assetEvidenceSources.sourceFindingId, assetEvidenceVerdicts.sourceFindingId),
    ))
    .innerJoin(assetEvidenceSourceMetadata, and(eq(assetEvidenceSourceMetadata.assetEvidenceSourceId, assetEvidenceSources.id), eq(assetEvidenceSourceMetadata.label, 'Port')))
    .where(and(ofCheck(supportingAssetId, kind), eq(assetEvidenceSourceMetadata.value, String(port))))
    .orderBy(asc(assetEvidenceVerdicts.observedAt));

  const findingOf = async (supportingAssetId: string, kind: MisconfigurationKind): Promise<string> => (await db.select({ id: assetEvidence.id }).from(assetEvidence)
    .where(ofCheck(supportingAssetId, kind)))[0].id;

  const layerVerdict = async (supportingAssetId: string) =>
    services.withOrigin(adminOrigin).crqIndicators.getAssetControlVerdict({ supportingAssetId, capabilityExternalId: 'DIT-PQC' });

  const createAsset = async (name: string): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
      id, name, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host',
    });
    return id;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorId = (await services.withOrigin(adminOrigin).integrationSettings.getConnectorId('openaev'))!;
    tenantId = setup.tenantId;
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    portalId = await createAsset('portal');
    backofficeId = await createAsset('backoffice');
    mailId = await createAsset('mail');
    await services.withOrigin(connectorOrigin).openaevConnector.upsertAssets({
      connectorId,
      assets: ['oaev-portal', 'oaev-backoffice', 'oaev-mail'].map((sourceAssetId) => ({
        sourceAssetId, openaevTenantId: 'oaev-tenant', needsDescriptionFetch: false, isEndpoint: sourceAssetId !== 'oaev-mail',
      })),
    });
  });

  it('writes every check of a port the report proves tested, passed or failed, and no "post-quantum ready" finding, the layer every check measures failing on any', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], LEGACY_TLS11)], undefined, [endpoint('oaev-portal', 443, { accepted_versions: ['TLSv1.1', 'TLSv1.3'] })])]));

    expect(await checksOf(portalId)).toEqual([
      'ca_on_p256:443 dismissed',
      'key_below_transition_floor:443 dismissed',
      'legacy_protocol:443 applicable',
      'no_hybrid_key_exchange:443 dismissed',
      'no_tls13:443 dismissed',
      'weak_certificate:443 dismissed',
    ]);
    expect(await layerVerdict(portalId)).toBe('failed');
  });

  it('places a classical key exchange exposure on the port the report shows it on, and fails the layer there', async () => {
    const exposure: OpenaevInjectFinding = { finding_id: uuidv7(), finding_type: 'cve', finding_value: 'TLS-PQC-CLASSICAL-KEY-EXCHANGE', finding_asset: { asset_id: 'oaev-portal' } };
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [exposure], undefined, [
      endpoint('oaev-portal', 443),
      endpoint('oaev-portal', 8443, { hybrid_pqc: false, negotiated_group: 'x25519' }),
    ])]));

    expect((await checksOf(portalId)).filter((state) => state.startsWith('no_hybrid'))).toEqual(['no_hybrid_key_exchange:443 dismissed', 'no_hybrid_key_exchange:8443 applicable']);
    expect(await layerVerdict(portalId)).toBe('failed');
    const ports = await db.selectDistinct({ port: assetEvidenceSourceMetadata.value })
      .from(assetEvidenceSourceMetadata)
      .innerJoin(assetEvidenceSources, eq(assetEvidenceSources.id, assetEvidenceSourceMetadata.assetEvidenceSourceId))
      .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceSources.assetEvidenceId))
      .where(eq(assetEvidence.supportingAssetId, portalId))
      .orderBy(asc(assetEvidenceSourceMetadata.value));
    expect(ports).toEqual([{ port: '443' }, { port: '8443' }]);
  });

  it('fails the layer on an asset without TLS 1.3 as on one without the hybrid key exchange, and passes it on one with both', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal', 'oaev-backoffice', 'oaev-mail'] }, [
      finding(['oaev-portal'], NO_TLS13),
      finding(['oaev-backoffice'], NO_HYBRID),
    ], undefined, [
      endpoint('oaev-portal', 443, { accepted_versions: ['TLSv1.2'] }),
      endpoint('oaev-backoffice', 443, { hybrid_pqc: false, negotiated_group: 'x25519' }),
      endpoint('oaev-mail', 443),
    ])]));

    expect((await checksOf(portalId)).filter((state) => state.startsWith('no_'))).toEqual(['no_hybrid_key_exchange:443 dismissed', 'no_tls13:443 applicable']);
    expect(await layerVerdict(portalId)).toBe('failed');
    expect(await layerVerdict(backofficeId)).toBe('failed');
    expect(await layerVerdict(mailId)).toBe('passed');
  });

  it('reads a failed check that passes on the next run as not exposed, never as no longer reported, with one run each', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(3), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], NO_HYBRID)], undefined, [endpoint('oaev-portal', 443, { hybrid_pqc: false })])]));
    await sync(fakeOpenaev([check('inject-2', hoursAgo(1), { assets: ['oaev-portal'] }, [], undefined, [endpoint('oaev-portal', 443)])]));

    expect(await runsOf(portalId, 'no_hybrid_key_exchange', 443)).toEqual([{ isExposed: true }, { isExposed: false }]);
    const [hybrid] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .where(ofCheck(portalId, 'no_hybrid_key_exchange'));
    const detail = await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(hybrid.id);
    expect(detail?.history.at(-1)).toMatchObject({ state: 'dismissed', origin: 'not_exposed' });
    expect(await layerVerdict(portalId)).toBe('passed');
  });

  it('logs a run that finds a check as it was, each run an occurrence of the check', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(3), { assets: ['oaev-portal'] }, [], undefined, [endpoint('oaev-portal', 443)])]));
    await sync(fakeOpenaev([check('inject-2', hoursAgo(1), { assets: ['oaev-portal'] }, [], undefined, [endpoint('oaev-portal', 443)])]));

    expect(await runsOf(portalId, 'no_tls13', 443)).toEqual([{ isExposed: false }, { isExposed: false }]);
  });

  it('leaves the checks of a port the run could not reach, and of an asset it skipped, as they were', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(3), { assets: ['oaev-portal', 'oaev-mail'] }, [finding(['oaev-portal'], MAIL_NO_HYBRID)], undefined, [
      endpoint('oaev-portal', 443),
      endpoint('oaev-portal', 993, { hybrid_pqc: false }),
      endpoint('oaev-mail', 443),
    ])]));
    await sync(fakeOpenaev([check('inject-2', hoursAgo(1), { assets: ['oaev-portal', 'oaev-mail'] }, [finding(['oaev-portal'], HANDSHAKE_FAILED.replace(':443', ':993'))], { 'oaev-mail': [skipped] }, [
      endpoint('oaev-portal', 443),
      endpoint('oaev-portal', 993, { reachable: false }),
    ])]));

    expect((await checksOf(portalId)).filter((state) => state.startsWith('no_hybrid'))).toEqual(['no_hybrid_key_exchange:443 dismissed', 'no_hybrid_key_exchange:993 applicable']);
    expect(await runsOf(portalId, 'no_hybrid_key_exchange', 993)).toEqual([{ isExposed: true }]);
    expect(await runsOf(mailId, 'no_hybrid_key_exchange', 443)).toEqual([{ isExposed: false }]);
  });

  it('leaves the transition floor of a port whose certificate the run reports weak as it was', async () => {
    const weak = 'portal.example:443: certificate \'CN=portal\' is weak: signed with sha1WithRSAEncryption';
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], weak)], undefined, [endpoint('oaev-portal', 443)])]));

    const checks = await checksOf(portalId);
    expect(checks).toContain('weak_certificate:443 applicable');
    expect(checks.some((state) => state.startsWith('key_below_transition_floor'))).toBe(false);
  });

  it('retires a migrated key exchange finding with no port at the first run testing a port of its asset, which then reads from its ports alone', async () => {
    const migratedAt = hoursAgo(48);
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [tlsPqcMessage({
      id: 'oaev-portal:tls-pqc:no_hybrid_key_exchange:',
      assetId: portalId,
      observedAt: migratedAt,
      scope: 'tls-pqc:oaev-portal',
      provenance: { link: 'https://openaev.test/injects/inject-migrated' },
      kind: 'no_hybrid_key_exchange',
      port: null,
      failed: true,
    })]);
    expect(await layerVerdict(portalId)).toBe('failed');

    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [], undefined, [endpoint('oaev-portal', 443)])]));

    expect((await checksOf(portalId)).filter((state) => state.startsWith('no_hybrid'))).toEqual(['no_hybrid_key_exchange:443 dismissed', 'no_hybrid_key_exchange: dismissed']);
    const detail = await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(await findingOf(portalId, 'no_hybrid_key_exchange'));
    expect(detail?.history.at(-1)).toMatchObject({ state: 'dismissed' });
    expect(await layerVerdict(portalId)).toBe('passed');
  });

  it('retires a migrated key exchange pass with no port at the first run testing a port of its asset, no old pass staying beside the ports', async () => {
    await fileObservations(services.withOrigin(connectorOrigin), connectorId, [tlsPqcMessage({
      id: 'oaev-portal:tls-pqc:no_hybrid_key_exchange:',
      assetId: portalId,
      observedAt: hoursAgo(48),
      scope: 'tls-pqc:oaev-portal',
      provenance: { link: 'https://openaev.test/injects/inject-migrated' },
      kind: 'no_hybrid_key_exchange',
      port: null,
      failed: false,
    })]);

    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], NO_HYBRID)], undefined, [endpoint('oaev-portal', 443, { hybrid_pqc: false })])]));

    expect((await checksOf(portalId)).filter((state) => state.startsWith('no_hybrid'))).toEqual(['no_hybrid_key_exchange:443 applicable', 'no_hybrid_key_exchange: dismissed']);
    expect(await layerVerdict(portalId)).toBe('failed');
  });

  it('leaves a check its runs no longer reach out of the asset\'s result once its last run is past the validity of a test result', async () => {
    await services.withOrigin(adminOrigin).crqIndicatorSettings.updateCrqIndicatorSettings({ measuredValidityDays: 7 });
    await sync(fakeOpenaev([check('inject-1', hoursAgo(24 * 20), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], MAIL_NO_HYBRID)], undefined, [
      endpoint('oaev-portal', 443),
      endpoint('oaev-portal', 993, { hybrid_pqc: false }),
    ])]));
    expect(await layerVerdict(portalId)).toBe('expired');

    await sync(fakeOpenaev([check('inject-2', hoursAgo(1), { assets: ['oaev-portal'] }, [], undefined, [endpoint('oaev-portal', 443)])]));

    expect((await checksOf(portalId)).filter((state) => state.startsWith('no_hybrid'))).toEqual(['no_hybrid_key_exchange:443 dismissed', 'no_hybrid_key_exchange:993 applicable']);
    expect(await layerVerdict(portalId)).toBe('passed');
  });

  it('writes the defects alone on an OpenAEV that exposes no structured output, passing nothing', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], NO_HYBRID), finding(['oaev-portal'], NOT_CHECKED)])]));

    expect(await checksOf(portalId)).toEqual(['no_hybrid_key_exchange:443 applicable']);
  });

  it('reads the asset of a finding from the deprecated list of an older OpenAEV', async () => {
    const older: OpenaevInjectFinding = { finding_id: uuidv7(), finding_type: 'vulnerability', finding_value: CA_ON_P256, finding_assets: [{ asset_id: 'oaev-portal' }] };
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [older])]));

    expect(await checksOf(portalId)).toEqual(['ca_on_p256:443 applicable']);
  });

  it('reads a one-off test of an asset as its result for the layer, and an asset no run tested as untested', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-backoffice'] }, [], undefined, [endpoint('oaev-backoffice', 443)])]));

    expect(await layerVerdict(backofficeId)).toBe('passed');
    expect(await layerVerdict(mailId)).toBe('untested');
  });

  it('names the OpenAEV tenant and kind of the asset on its sources and on the findings the check imported', async () => {
    await db.insert(supportingAssetSources).values({
      id: uuidv7(), tenantId, supportingAssetId: portalId,
      connectorId, sourceAssetId: 'oaev-portal', reportedCategoryId: 'host',
    });
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], LEGACY_TLS10)])]));

    const asset = await services.withOrigin(adminOrigin).supportingAssets.getSupportingAsset(portalId);
    expect(asset?.sources.find((source) => source.connectorId === connectorId)).toMatchObject({ openaevTenantId: 'oaev-tenant', openaevAssetIsEndpoint: true });
    const [misconfiguration] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .where(and(eq(assetEvidence.supportingAssetId, portalId), isNotNull(assetEvidence.checkName)));
    const detail = await services.withOrigin(adminOrigin).supportingAssets.getEvidenceDetail(misconfiguration.id);
    expect(detail?.sources).toEqual([expect.objectContaining({ connectorId, link: expect.stringContaining('/oaev-tenant/admin/') })]);
  });

  it('shows the result of a control on an asset to its own tenant only', async () => {
    await sync(fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [], undefined, [endpoint('oaev-portal', 443)])]));
    const other = await createTenantWithAdmin(services);

    expect(await layerVerdict(portalId)).toBe('passed');
    // No check of its own measures the layer for the other tenant.
    expect(await services.withOrigin(other.origin).crqIndicators.getAssetControlVerdict({ supportingAssetId: portalId, capabilityExternalId: 'DIT-PQC' })).toBeNull();
  });

  it('writes nothing when the same results are synced again', async () => {
    const openaev = fakeOpenaev([check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], NO_HYBRID)], { 'oaev-portal': [warning] }, [endpoint('oaev-portal', 443, { hybrid_pqc: false })])]);
    await sync(openaev);
    const mapping = await definitionMappingState();
    expect(mapping.rows.length).toBeGreaterThan(0);

    const events = await recordDataChanges(() => sync(openaev));

    expect(events.filter(({ table }) => table.startsWith('asset_evidence') || table.startsWith('finding_definition_mapping'))).toEqual([]);
    expect(await definitionMappingState()).toEqual(mapping);
  });

  it('should link every observation of a check to the page of its inject, in its simulation when it ran in one', async () => {
    const inject = check('inject-1', hoursAgo(1), { assets: ['oaev-portal'] }, [finding(['oaev-portal'], NO_TLS13)], undefined, [endpoint('oaev-portal', 443, { accepted_versions: ['TLSv1.2'] })]);
    const atomic = check('inject-2', hoursAgo(2), { assets: ['oaev-mail'] }, [], undefined, [endpoint('oaev-mail', 443)]);
    await sync(fakeOpenaev([
      { ...inject, inject: { ...inject.inject, inject_exercise: 'simulation-1' }, simulation: { id: 'simulation-1', name: 'Weekly TLS run' } },
      atomic,
    ]));
    const linksOf = async (supportingAssetId: string) => (await db
      .select({ link: assetEvidenceSources.link })
      .from(assetEvidenceSources)
      .innerJoin(assetEvidence, eq(assetEvidence.id, assetEvidenceSources.assetEvidenceId))
      .where(eq(assetEvidence.supportingAssetId, supportingAssetId))).map(({ link }) => link);

    expect(new Set(await linksOf(portalId))).toEqual(new Set(['https://openaev.test/oaev-tenant/admin/simulations/simulation-1/injects/inject-1']));
    expect(new Set(await linksOf(mailId))).toEqual(new Set(['https://openaev.test/oaev-tenant/admin/atomic_testings/inject-2']));
  });

  describe('an asset OpenCRQ does not know', () => {
    const withoutMail = () => new Map([['oaev-portal', portalId], ['oaev-backoffice', backofficeId]]);
    const readingState = async () => (await services.withOrigin(connectorOrigin).openaevConnector.getTlsPqcState(connectorId, 'oaev-tenant'))!;
    const portalAndMail = (listedAt: Date): FakeCheck => ({
      ...check('inject-1', listedAt, { assets: ['oaev-portal', 'oaev-mail'] }, [], undefined, [endpoint('oaev-portal', 443), endpoint('oaev-mail', 443)]),
      listedAt,
    });

    it('should file the result once the inventory it runs knows the asset', async () => {
      let inventories = 0;
      await sync(fakeOpenaev([portalAndMail(hoursAgo(1))]), {
        assetIdMap: withoutMail(),
        ensureInventory: () => {
          inventories += 1;
          return Promise.resolve(knownAssets());
        },
      });

      expect(inventories).toBe(1);
      expect(await runsOf(mailId, 'no_tls13', 443)).toEqual([{ isExposed: false }]);
    });

    it('should file a run left out at the next reading once its asset is known, filing nothing twice on the others', async () => {
      const openaev = fakeOpenaev([portalAndMail(hoursAgo(1))]);
      await sync(openaev, { assetIdMap: withoutMail() });
      expect(await runsOf(portalId, 'no_tls13', 443)).toEqual([{ isExposed: false }]);
      expect(await checksOf(mailId)).toEqual([]);

      await sync(openaev);

      expect(await runsOf(mailId, 'no_tls13', 443)).toEqual([{ isExposed: false }]);
      expect(await runsOf(portalId, 'no_tls13', 443)).toEqual([{ isExposed: false }]);
    });

    it('should file once a run left out at one reading, its asset still unknown at the next, known three readings later', async () => {
      const openaev = fakeOpenaev([portalAndMail(hoursAgo(1))]);
      let inventories = 0;
      const inventoryWithoutMail = () => {
        inventories += 1;
        return Promise.resolve(withoutMail());
      };

      await sync(openaev, { assetIdMap: withoutMail(), ensureInventory: inventoryWithoutMail });
      expect(await readingState()).toMatchObject({ leftOutInjectIds: ['inject-1'], refusedAssetIds: ['oaev-mail'] });
      await sync(openaev, { assetIdMap: withoutMail(), ensureInventory: inventoryWithoutMail });
      await sync(openaev, { assetIdMap: withoutMail(), ensureInventory: inventoryWithoutMail });
      expect(inventories).toBe(1);
      expect(await checksOf(mailId)).toEqual([]);

      await sync(openaev);

      expect(await runsOf(mailId, 'no_tls13', 443)).toEqual([{ isExposed: false }]);
      expect(await runsOf(portalId, 'no_tls13', 443)).toEqual([{ isExposed: false }]);
      expect(await readingState()).toMatchObject({ leftOutInjectIds: [], refusedAssetIds: [] });
    });

    it('should file the known assets when the inventory fails, and the rest once it succeeds', async () => {
      const openaev = fakeOpenaev([portalAndMail(hoursAgo(1))]);

      await sync(openaev, { assetIdMap: withoutMail(), ensureInventory: () => Promise.reject(new Error('OpenAEV answered 502')) });
      expect(await runsOf(portalId, 'no_tls13', 443)).toEqual([{ isExposed: false }]);
      expect(await readingState()).toMatchObject({ leftOutInjectIds: ['inject-1'], refusedAssetIds: [], inventoryAskedAt: null });

      await sync(openaev, { assetIdMap: withoutMail(), ensureInventory: () => Promise.resolve(knownAssets()) });
      expect(await runsOf(mailId, 'no_tls13', 443)).toEqual([{ isExposed: false }]);
    });
  });

  it('should file once a run that finishes after a reading listed it unfinished', async () => {
    const running = check('inject-1', hoursAgo(0), { assets: ['oaev-portal'] }, [], undefined, [endpoint('oaev-portal', 443)]);
    const run: FakeCheck = { ...running, inject: { ...running.inject, inject_status: { status_name: 'EXECUTING', tracking_end_date: null } }, listedAt: hoursAgo(0.01) };
    const openaev = fakeOpenaev([run]);

    await sync(openaev);
    expect(await checksOf(portalId)).toEqual([]);

    run.inject = running.inject;
    run.listedAt = undefined;
    await sync(openaev);
    await sync(openaev);

    expect(await runsOf(portalId, 'no_tls13', 443)).toEqual([{ isExposed: false }]);
  });
});
