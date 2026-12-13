import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin, MisconfigurationCheck, MisconfigurationKind } from '@app/module';
import { assetEvidence, cve, findingDefinitions, mitreTechniques, supportingAssetsRepository, TECHNIQUE_T1003, TLS_PQC_CHECK_KINDS, TLS_PQC_CHECK_NAMES, UNRECOGNISED_LINE_KIND } from '@app/module';
import { asc, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { backendPid, untilBlockedOn } from '../../helpers/overlapping-writes';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
const legacyTlsPqcDelete = (): string => {
  const file = readdirSync(MIGRATIONS).find((name) => name.endsWith('_every_finding_has_a_definition.sql'))!;
  return /DELETE FROM "asset_evidence"[^;]*;/.exec(readFileSync(join(MIGRATIONS, file), 'utf8'))![0];
};

describe('Finding definitions', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let userId: string;

  const asset = async (origin: EventOrigin = adminOrigin): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(origin).supportingAssets.createSupportingAsset({
      id, name: `Host ${id.slice(-6)}`, description: null, ownerId: null, exposure: 'internal', categoryId: 'host',
    });
    return id;
  };

  const insertCve = async (publishedId: string, tenant = tenantId): Promise<string> => {
    const id = uuidv7();
    await db.insert(cve).values([{ id, tenantId: tenant, cveId: publishedId }]);
    return id;
  };

  const observed = (supportingAssetId: string, finding: {
    cveId?: string,
    technique?: { id: string, expectationType: 'detection' | 'prevention', platform: string | null, scenario: string },
    misconfiguration?: { check: MisconfigurationCheck, kind: MisconfigurationKind, port?: number | null, detail?: string | null },
  }) => ({
    id: uuidv7(),
    evaluatedAt: new Date(),
    supportingAssetId,
    cveId: finding.cveId ?? null,
    mitreTechniqueId: finding.technique?.id ?? null,
    expectationType: finding.technique?.expectationType ?? null,
    securityPlatformType: finding.technique?.platform ?? null,
    sourceScenarioId: finding.technique?.scenario ?? null,
    misconfigurationCheck: finding.misconfiguration?.check ?? null,
    misconfigurationKind: finding.misconfiguration?.kind ?? null,
    misconfigurationPort: finding.misconfiguration?.port ?? null,
    misconfigurationDetail: finding.misconfiguration?.detail ?? null,
    isExposed: true,
    connectorId,
    sourceFindingId: uuidv7(),
  });

  const sync = (rows: Array<ReturnType<typeof observed>>, origin: EventOrigin = connectorOrigin) =>
    services.withOrigin(origin).supportingAssets.bulkUpsertEvidence(rows);

  const definitions = () => db
    .select({
      id: findingDefinitions.id,
      kind: findingDefinitions.kind,
      namespace: findingDefinitions.namespace,
      identifier: findingDefinitions.identifier,
      code: findingDefinitions.code,
      name: findingDefinitions.name,
      testsTechniques: findingDefinitions.testsTechniques,
      testsFunction: findingDefinitions.testsFunction,
      testsFamily: findingDefinitions.testsFamily,
    })
    .from(findingDefinitions)
    .where(eq(findingDefinitions.tenantId, tenantId))
    .orderBy(asc(findingDefinitions.kind), asc(findingDefinitions.namespace), sql`${findingDefinitions.identifier} collate "C"`);

  const definitionsOfFindings = (supportingAssetId: string) => db
    .select({ findingId: assetEvidence.id, definitionId: assetEvidence.definitionId })
    .from(assetEvidence)
    .where(eq(assetEvidence.supportingAssetId, supportingAssetId));

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    userId = setup.userId;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    connectorId = (await services.withOrigin(connectorOrigin).integrationSettings.getConnectorId('openaev'))!;
  });

  it('should file a CVE under one vulnerability definition carrying the id of its cve row', async () => {
    const [first, second] = [await asset(), await asset()];
    const cveId = await insertCve('CVE-2026-1234');

    await sync([observed(first, { cveId }), observed(second, { cveId })]);

    expect(await definitions()).toEqual([{
      id: cveId, kind: 'vulnerability', namespace: 'cve', identifier: 'CVE-2026-1234', code: 'CVE-2026-1234', name: 'CVE-2026-1234',
      testsTechniques: null, testsFunction: null, testsFamily: null,
    }]);
    expect((await definitionsOfFindings(first)).map((row) => row.definitionId)).toEqual([cveId]);
    expect((await definitionsOfFindings(second)).map((row) => row.definitionId)).toEqual([cveId]);
  });

  it('should file each tls-pqc check under an expectation named as the screens name it, and an unrecognised line under a misconfiguration', async () => {
    const assetId = await asset();

    await sync([...TLS_PQC_CHECK_KINDS, 'unrecognised_line' as const].map((kind) => observed(assetId, { misconfiguration: { check: 'tls-pqc', kind, port: 443 } })));

    const codes: Record<typeof TLS_PQC_CHECK_KINDS[number], string> = {
      no_hybrid_key_exchange: 'hybrid_key_exchange',
      legacy_protocol: 'legacy_protocol_refused',
      no_tls13: 'tls13_supported',
      ca_on_p256: 'ca_off_p256',
      key_below_transition_floor: 'key_above_transition_floor',
      weak_certificate: 'certificate_not_weak',
    };
    expect(await definitions()).toEqual(expect.arrayContaining([
      ...TLS_PQC_CHECK_KINDS.map((kind) => expect.objectContaining({
        kind: 'expectation', namespace: 'tls-pqc', code: codes[kind], identifier: codes[kind], name: TLS_PQC_CHECK_NAMES[kind], testsTechniques: null,
      })),
      expect.objectContaining({ kind: 'misconfiguration', namespace: 'tls-pqc', code: 'unrecognised_line', identifier: 'unrecognised_line', name: 'Unrecognised line' }),
    ]));
    expect(await definitions()).toHaveLength(7);
  });

  it('should file a technique under one expectation per technique, function and family, whatever the scenario', async () => {
    const assetId = await asset();
    const [technique] = await db.select({ externalId: mitreTechniques.externalId, name: mitreTechniques.name }).from(mitreTechniques).where(eq(mitreTechniques.id, TECHNIQUE_T1003));
    const run = (expectationType: 'detection' | 'prevention', platform: string | null, scenario: string) =>
      observed(assetId, { technique: { id: TECHNIQUE_T1003, expectationType, platform, scenario } });

    await sync([
      run('detection', 'EDR', 'scenario-a'),
      run('detection', 'EDR', 'scenario-b'),
      run('prevention', 'EDR', 'scenario-a'),
      run('detection', null, 'scenario-a'),
      run('detection', 'unknown', 'scenario-a'),
    ]);

    const expectation = (code: string, testsFunction: string, testsFamily: string | null) => ({
      kind: 'expectation', namespace: 'openaev', identifier: code, code, name: technique.name, testsTechniques: [technique.externalId], testsFunction, testsFamily,
    });
    expect((await definitions()).map(({ id: _id, ...definition }) => definition)).toEqual([
      expectation(`${technique.externalId}:detection:`, 'detect', null),
      expectation(`${technique.externalId}:detection:EDR`, 'detect', 'EDR'),
      expectation(`${technique.externalId}:detection:unknown`, 'detect', 'unknown'),
      expectation(`${technique.externalId}:prevention:EDR`, 'prevent', 'EDR'),
    ]);
    const findings = await definitionsOfFindings(assetId);
    expect(findings).toHaveLength(5);
    expect(new Set(findings.map((row) => row.definitionId)).size).toBe(4);
  });

  describe('a weakness no CVE names', () => {
    it('should file two spellings of one OpenAEV weakness as two findings sharing one definition, named by the first', async () => {
      const assetId = await asset();
      await sync([observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: 'Directory listing' } })]);
      await sync([observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: '  directory \t LISTING ' } })]);

      expect(await definitions()).toEqual([expect.objectContaining({
        kind: 'misconfiguration', namespace: 'openaev', identifier: 'directory listing', code: null, name: 'Directory listing', testsTechniques: null,
      })]);
      const findings = await definitionsOfFindings(assetId);
      expect(findings).toHaveLength(2);
      expect(new Set(findings.map((row) => row.definitionId)).size).toBe(1);
    });

    it('should give the same weakness text from OpenAEV and from XTM One two definitions', async () => {
      const assetId = await asset();
      await sync([observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: 'codeql: js/sql-injection' } })]);
      await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([{
        source: 'github_code_scanning', externalId: 'cs-1', asset: { supportingAssetId: assetId }, weakness: 'codeql: js/sql-injection', status: 'open', observedAt: new Date(),
      }]);

      expect((await definitions()).map(({ namespace, identifier }) => ({ namespace, identifier }))).toEqual([
        { namespace: 'openaev', identifier: 'codeql: js/sql-injection' },
        { namespace: 'xtm-one', identifier: 'codeql: js/sql-injection' },
      ]);
    });
  });

  it('should write the description of the observation that creates a definition, and keep it when another files under it', async () => {
    const assetId = await asset();
    const weakness = { misconfiguration: { check: 'openaev-weakness' as const, kind: 'openaev_weakness' as const, detail: 'Directory listing' } };
    const fileDescribed = async (supportingAssetId: string, definitionDescription: string) =>
      services.withOrigin(connectorOrigin).supportingAssets.bulkUpsertEvidence([{ ...observed(supportingAssetId, weakness), definitionDescription }]);
    await fileDescribed(assetId, 'The server lists a directory.');
    await fileDescribed(await asset(), 'Another wording.');

    expect(await db.select({ description: findingDefinitions.description }).from(findingDefinitions).where(eq(findingDefinitions.tenantId, tenantId)))
      .toEqual([{ description: 'The server lists a directory.' }]);
  });

  it('should file nothing more when the same data is synced again', async () => {
    const assetId = await asset();
    const cveId = await insertCve('CVE-2026-0001');
    const batch = () => [
      observed(assetId, { cveId }),
      observed(assetId, { misconfiguration: { check: 'tls-pqc', kind: 'no_tls13', port: 443 } }),
      observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: 'Directory listing' } }),
    ];
    await sync(batch());
    const filed = await definitions();

    await sync(batch());

    expect(await definitions()).toEqual(filed);
  });

  it('should file the definition of a finding attached by hand and of one inserted straight into the table', async () => {
    const assetId = await asset();
    await services.withOrigin(adminOrigin).supportingAssets.createEvidence({
      id: uuidv7(), supportingAssetId: assetId, cve: { publishedId: 'CVE-2026-0002' }, userId,
    });
    await db.insert(assetEvidence).values([{
      id: uuidv7(), supportingAssetId: assetId, tenantId, misconfigurationCheck: 'xtm-one-weakness', misconfigurationKind: 'xtm_one_weakness', misconfigurationDetail: 'Open S3 bucket',
    }]);

    expect((await definitions()).map(({ kind, namespace, identifier }) => ({ kind, namespace, identifier }))).toEqual([
      { kind: 'misconfiguration', namespace: 'xtm-one', identifier: 'open s3 bucket' },
      { kind: 'vulnerability', namespace: 'cve', identifier: 'CVE-2026-0002' },
    ]);
  });

  describe('a row the filing rule cannot place', () => {
    it('should be refused by the service with a readable message, filing nothing', async () => {
      const assetId = await asset();

      await expect(sync([observed(assetId, { misconfiguration: { check: 'tls-pqc', kind: 'handshake_failed', port: 443 } })]))
        .rejects.toThrow('a tls-pqc finding is one of its checks or a line it does not recognise');
      await expect(sync([observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: '  ' } })]))
        .rejects.toThrow('a weakness finding names its weakness in its detail');
      expect(await definitions()).toEqual([]);
    });

    it('should be refused by the database when written past the service, filing nothing', async () => {
      const assetId = await asset();
      const insert = (kind: MisconfigurationKind, check: MisconfigurationCheck, detail: string | null) => db.insert(assetEvidence).values([{
        id: uuidv7(), supportingAssetId: assetId, tenantId, misconfigurationCheck: check, misconfigurationKind: kind, misconfigurationDetail: detail,
      }]);

      await expect(insert('not_checked', 'tls-pqc', null)).rejects.toThrow(expect.objectContaining({ cause: expect.objectContaining({ message: expect.stringContaining('none of its checks') }) }));
      await expect(insert('openaev_weakness', 'openaev-weakness', null)).rejects.toThrow(expect.objectContaining({ cause: expect.objectContaining({ message: expect.stringContaining('no detail to name it') }) }));
      expect(await definitions()).toEqual([]);
    });
  });

  it('should file nothing when its batch fails after filing the definitions', async () => {
    const assetId = await asset();

    await expect(sync([
      observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: 'Directory listing' } }),
      observed(uuidv7(), { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: 'Open redirect' } }),
    ])).rejects.toThrow();

    expect(await definitions()).toEqual([]);
  });

  it('should have the migration delete, before its backfill, the tls-pqc findings no definition files', async () => {
    const assetId = await asset();
    const filed: Array<MisconfigurationKind> = [...TLS_PQC_CHECK_KINDS, UNRECOGNISED_LINE_KIND];
    await sync(filed.map((kind) => observed(assetId, { misconfiguration: { check: 'tls-pqc', kind, port: 443 } })));
    const [{ id: definitionId }] = await definitions();
    const rollback = new Error('rollback');

    await expect(db.transaction(async (tx) => {
      await tx.execute(sql`ALTER TABLE asset_evidence DISABLE TRIGGER asset_evidence_file_definition`);
      await tx.insert(assetEvidence).values((['handshake_failed', 'not_checked'] as const).map((kind) => ({
        id: uuidv7(), supportingAssetId: assetId, tenantId, misconfigurationCheck: 'tls-pqc' as const, misconfigurationKind: kind, misconfigurationPort: 443, definitionId,
      })));
      await tx.execute(sql.raw(legacyTlsPqcDelete()));
      const kept = await tx.select({ kind: assetEvidence.misconfigurationKind }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId));
      expect(kept.map((row) => row.kind).toSorted()).toEqual(filed.toSorted());
      throw rollback;
    })).rejects.toBe(rollback);
  });

  it('should keep one definition per kind, namespace and identifier within a tenant, and each tenant its own', async () => {
    const assetId = await asset();
    const other = await createTenantWithAdmin(services);
    const otherAssetId = await asset(other.origin);
    await sync([observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: 'Directory listing' } })]);
    await db.insert(assetEvidence).values([{
      id: uuidv7(), supportingAssetId: otherAssetId, tenantId: other.tenantId, misconfigurationCheck: 'openaev-weakness', misconfigurationKind: 'openaev_weakness', misconfigurationDetail: 'Directory listing',
    }]);

    const [ours] = await definitions();
    await expect(db.insert(findingDefinitions).values([{
      id: uuidv7(), tenantId, kind: 'misconfiguration', namespace: 'openaev', identifier: 'directory listing', name: 'Directory listing',
    }])).rejects.toThrow();
    const theirs = await db.select({ id: findingDefinitions.id }).from(findingDefinitions).where(eq(findingDefinitions.tenantId, other.tenantId));
    expect(theirs).toHaveLength(1);
    expect(theirs[0].id).not.toBe(ours.id);
    const { views } = repositoryContextOf(db, adminOrigin);
    expect(await db.select({ id: views.findingDefinitions.id }).from(views.findingDefinitions)).toEqual([{ id: ours.id }]);
  });

  it('should let the daily purge delete a CVE nothing carries, and its definition with it', async () => {
    const assetId = await asset();
    const cveId = await insertCve('CVE-2026-0003');
    await sync([observed(assetId, { cveId })]);
    await db.delete(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId));

    await services.withOrigin({ type: 'job', tenantId, jobKind: 'jobs-retention', interactive: false }).cve.purgeOutOfScope();

    expect(await db.select({ id: cve.id }).from(cve).where(eq(cve.id, cveId))).toEqual([]);
    expect(await definitions()).toEqual([]);
  });

  it('should not deadlock two syncs filing the same new definitions in opposite orders', async () => {
    // Created in this order, so that each asset sorts before the next one in the order findings are locked in.
    const [first, held, third, fourth, fifth] = [await asset(), await asset(), await asset(), await asset(), await asset()];
    const weakness = (supportingAssetId: string, detail: string) =>
      observed(supportingAssetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail } });
    await sync([weakness(held, 'Held')]);

    // A writer holding a finding the first sync reaches between its two new definitions.
    let releaseHolder!: () => void;
    const holderReleased = new Promise<void>((resolve) => {
      releaseHolder = resolve;
    });
    let holderPid!: number;
    let holderLocked!: () => void;
    const locked = new Promise<void>((resolve) => {
      holderLocked = resolve;
    });
    const holder = db.transaction(async (tx) => {
      holderPid = await backendPid(tx);
      await supportingAssetsRepository.lockFindingsOnAssets(repositoryContextOf(tx, connectorOrigin), [held]);
      holderLocked();
      await holderReleased;
    });
    await locked;

    let firstPid: number | undefined;
    const firstSync = db.transaction(async (tx) => {
      firstPid = await backendPid(tx);
      await createTestServices(tx).withOrigin(connectorOrigin).supportingAssets.bulkUpsertEvidence([
        weakness(first, 'Beta'), weakness(held, 'Held'), weakness(third, 'Alpha'),
      ]);
    });
    let secondSync: Promise<void> | undefined;
    try {
      await untilBlockedOn(() => firstPid, holderPid);
      let secondPid: number | undefined;
      secondSync = db.transaction(async (tx) => {
        secondPid = await backendPid(tx);
        await createTestServices(tx).withOrigin(connectorOrigin).supportingAssets.bulkUpsertEvidence([
          weakness(fourth, 'Alpha'), weakness(fifth, 'Beta'),
        ]);
      });
      await untilBlockedOn(() => secondPid, firstPid!);
    } finally {
      releaseHolder();
      await Promise.allSettled([holder, firstSync, secondSync]);
    }

    await expect(Promise.all([holder, firstSync, secondSync])).resolves.toBeDefined();
    expect((await definitions()).map(({ identifier }) => identifier)).toEqual(['alpha', 'beta', 'held']);
    expect(await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.tenantId, tenantId))).toHaveLength(5);
  });
});
