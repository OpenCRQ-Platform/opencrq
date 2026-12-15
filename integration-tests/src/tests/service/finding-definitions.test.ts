import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin, MisconfigurationCheck, MisconfigurationKind, ObservationMessage } from '@app/module';
import {
  assetEvidence,
  controlCapabilities,
  cve,
  findingDefinitionIdentifier,
  findingDefinitionMappingChanges,
  findingDefinitionMappingRemovals,
  findingDefinitions,
  fitDefenceFamily,
  mitreTechniques,
  supportingAssetsRepository,
  TECHNIQUE_T1003,
  TLS_PQC_CHECK_KINDS,
  TLS_PQC_CHECK_NAMES,
  UNRECOGNISED_LINE_KIND,
} from '@app/module';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { backendPid, untilBlockedOn } from '../../helpers/overlapping-writes';
import { createTenantWithAdmin } from '../../helpers/factories';
import { cveMessage, fileObservations, techniqueMessage, tlsPqcMessage, weaknessMessage } from '../../helpers/finding-messages';
import { db } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const MIGRATIONS = join(import.meta.dirname, '../../../../module/src/db/migrations');
/** The statements of `0064` that merge the definitions folding to one key, from its temporary table to its drop. */
const definitionMerge = (): Array<string> => {
  const file = readdirSync(MIGRATIONS).find((name) => name.endsWith('_definitions_keyed_by_code.sql'))!;
  const text = readFileSync(join(MIGRATIONS, file), 'utf8');
  const start = text.indexOf('CREATE TEMPORARY TABLE "finding_definition_rekey"');
  const end = text.indexOf('DROP TABLE "finding_definition_rekey";') + 'DROP TABLE "finding_definition_rekey";'.length;
  return text.slice(start, end).split('--> statement-breakpoint').map((statement) => statement.trim()).filter((statement) => statement !== '');
};

const LONG_FAMILY = `${'Endpoint detection and response '.repeat(8)}🛡 ${'x'.repeat(40)}`;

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
    cve?: string,
    technique?: { expectationType: 'detection' | 'prevention', platform: string | null, scenario: string },
    misconfiguration?: { check: MisconfigurationCheck, kind: MisconfigurationKind, port?: number | null, detail?: string | null },
  }): ObservationMessage => {
    const fixture = { id: uuidv7(), assetId: supportingAssetId, observedAt: new Date() };
    if (finding.cve !== undefined) {
      return cveMessage({ ...fixture, cve: finding.cve });
    }
    if (finding.technique !== undefined) {
      const { expectationType, platform, scenario } = finding.technique;
      const message = techniqueMessage({ ...fixture, technique: 'T1003', name: 'OS Credential Dumping', tested: expectationType === 'detection' ? 'detect' : 'prevent', family: platform ?? '', scenario });
      return platform === null ? { ...message, tests: { ...message.tests, defenceFamily: null } } : message;
    }
    const { check, kind, port, detail } = finding.misconfiguration!;
    return check === 'tls-pqc' ? tlsPqcMessage({ ...fixture, kind, port: port ?? null, failed: true }) : weaknessMessage({ ...fixture, name: detail ?? '' });
  };

  const sync = (messages: Array<ObservationMessage>, origin: EventOrigin = connectorOrigin) =>
    fileObservations(services.withOrigin(origin), connectorId, messages);

  const definitions = () => db
    .select({
      id: findingDefinitions.id,
      kind: findingDefinitions.kind,
      identifier: findingDefinitions.identifier,
      code: findingDefinitions.code,
      name: findingDefinitions.name,
      testsTechniques: findingDefinitions.testsTechniques,
      testsFunction: findingDefinitions.testsFunction,
      testsFamily: findingDefinitions.testsFamily,
    })
    .from(findingDefinitions)
    .where(eq(findingDefinitions.tenantId, tenantId))
    .orderBy(asc(findingDefinitions.kind), sql`${findingDefinitions.identifier} collate "C"`);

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

    await sync([observed(first, { cve: 'CVE-2026-1234' }), observed(second, { cve: 'CVE-2026-1234' })]);

    expect(await definitions()).toEqual([{
      id: cveId, kind: 'vulnerability', identifier: 'CVE-2026-1234', code: 'CVE-2026-1234', name: 'CVE-2026-1234',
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
        kind: 'expectation', code: codes[kind], identifier: codes[kind], name: TLS_PQC_CHECK_NAMES[kind], testsTechniques: null,
      })),
      expect.objectContaining({ kind: 'misconfiguration', code: 'unrecognised_line', identifier: 'unrecognised_line', name: 'Unrecognised line' }),
    ]));
    expect(await definitions()).toHaveLength(7);
  });

  it('should file a technique under one expectation per technique, function and family, whatever the scenario', async () => {
    const assetId = await asset();
    const [technique] = await db.select({ externalId: mitreTechniques.externalId, name: mitreTechniques.name }).from(mitreTechniques).where(eq(mitreTechniques.id, TECHNIQUE_T1003));
    const run = (expectationType: 'detection' | 'prevention', platform: string | null, scenario: string) =>
      observed(assetId, { technique: { expectationType, platform, scenario } });

    await sync([
      run('detection', 'EDR', 'scenario-a'),
      run('detection', 'EDR', 'scenario-b'),
      run('prevention', 'EDR', 'scenario-a'),
      run('detection', null, 'scenario-a'),
      run('detection', 'unknown', 'scenario-a'),
    ]);

    const expectation = (code: string, testsFunction: string, testsFamily: string | null) => ({
      kind: 'expectation', identifier: code, code, name: technique.name, testsTechniques: [technique.externalId], testsFunction, testsFamily,
    });
    expect((await definitions()).map(({ id: _id, ...definition }) => definition)).toEqual([
      expectation(`${technique.externalId}:detection:`, 'detect', null),
      expectation(`${technique.externalId}:detection:EDR`, 'detect', 'EDR'),
      expectation(`${technique.externalId}:detection:unknown`, 'detect', 'unknown'),
      expectation(`${technique.externalId}:prevention:EDR`, 'prevent', 'EDR'),
    ]);
    const findings = await definitionsOfFindings(assetId);
    expect(findings).toHaveLength(4);
    expect(new Set(findings.map((row) => row.definitionId)).size).toBe(4);
  });

  describe('a weakness no CVE names', () => {
    it('should file two spellings of one OpenAEV weakness as one finding under one definition, named by the first', async () => {
      const assetId = await asset();
      await sync([observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: 'Directory listing' } })]);
      await sync([observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: '  directory \t LISTING ' } })]);

      expect(await definitions()).toEqual([expect.objectContaining({
        kind: 'misconfiguration', identifier: 'directory listing', code: null, name: 'Directory listing', testsTechniques: null,
      })]);
      expect(await definitionsOfFindings(assetId)).toHaveLength(1);
    });

    it('should file the same weakness text from OpenAEV and from XTM One under one definition, its provider prefix kept', async () => {
      const assetId = await asset();
      await sync([observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: 'codeql: js/sql-injection' } })]);
      await services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([{
        source: 'github_code_scanning', externalId: 'cs-1', asset: { supportingAssetId: assetId }, weakness: 'codeql: js/sql-injection', status: 'open', observedAt: new Date(),
      }]);

      expect((await definitions()).map(({ identifier }) => identifier)).toEqual(['codeql: js/sql-injection']);
      expect(new Set((await definitionsOfFindings(assetId)).map((row) => row.definitionId)).size).toBe(1);
    });
  });

  it('should write the description of the observation that creates a definition, and keep it when another files under it', async () => {
    const assetId = await asset();
    const weakness = { misconfiguration: { check: 'openaev-weakness' as const, kind: 'openaev_weakness' as const, detail: 'Directory listing' } };
    const fileDescribed = async (supportingAssetId: string, definitionDescription: string) =>
      sync([{ ...observed(supportingAssetId, weakness), subject: { name: weakness.misconfiguration.detail, description: definitionDescription } }]);
    await fileDescribed(assetId, 'The server lists a directory.');
    await fileDescribed(await asset(), 'Another wording.');

    expect(await db.select({ description: findingDefinitions.description }).from(findingDefinitions).where(eq(findingDefinitions.tenantId, tenantId)))
      .toEqual([{ description: 'The server lists a directory.' }]);
  });

  it('should file nothing more when the same data is synced again', async () => {
    const assetId = await asset();
    await insertCve('CVE-2026-0001');
    const batch = () => [
      observed(assetId, { cve: 'CVE-2026-0001' }),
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

    expect((await definitions()).map(({ kind, identifier }) => ({ kind, identifier }))).toEqual([
      { kind: 'misconfiguration', identifier: 'open s3 bucket' },
      { kind: 'vulnerability', identifier: 'CVE-2026-0002' },
    ]);
  });

  it.each([
    { expectationType: 'detection' as const, testsFunction: 'detect' },
    { expectationType: 'prevention' as const, testsFunction: 'prevent' },
  ])('should file a technique entered by hand for $expectationType under its external id, its name and what it tests', async ({ expectationType, testsFunction }) => {
    const assetId = await asset();
    const findingId = uuidv7();

    await services.withOrigin(adminOrigin).supportingAssets.createEvidence({
      id: findingId, supportingAssetId: assetId, mitreTechniqueId: TECHNIQUE_T1003, expectationType, userId,
    });

    const [technique] = await db.select({ name: mitreTechniques.name }).from(mitreTechniques).where(eq(mitreTechniques.id, TECHNIQUE_T1003));
    const columns = ['id', 'kind', 'identifier', 'code', 'name', 'tests_techniques', 'tests_function', 'tests_family'];
    const { rows: [filed] } = await db.execute<{ stored: Record<string, unknown>, trigger: Record<string, unknown> }>(sql`
      select json_build_object(${sql.raw(columns.map((column) => `'${column}', f.${column}`).join(', '))}) as stored,
        json_build_object(${sql.raw(columns.map((column) => `'${column}', d.${column}`).join(', '))}) as trigger
      from asset_evidence e
      join finding_definitions f on f.id = e.definition_id
      join mitre_techniques t on t.id = e.mitre_technique_id
      cross join lateral finding_definition_of(e.id, e.cve_id, null, t.external_id, t.name, e.expectation_type, e.security_platform_type,
        e.misconfiguration_check, e.misconfiguration_kind, e.misconfiguration_detail) d
      where e.id = ${findingId}`);
    expect(filed.stored).toEqual(filed.trigger);
    expect(filed.stored).toEqual({
      id: findingId, kind: 'expectation', identifier: `T1003:${expectationType}:`, code: `T1003:${expectationType}:`, name: technique.name,
      tests_techniques: ['T1003'], tests_function: testsFunction, tests_family: null,
    });
  });

  it('should file every finding a message brings under the definition the database trigger files it under', async () => {
    const assetId = await asset();
    await insertCve('CVE-2026-0004');
    await sync([
      observed(assetId, { cve: 'CVE-2026-0004' }),
      ...[...TLS_PQC_CHECK_KINDS, UNRECOGNISED_LINE_KIND as MisconfigurationKind].map((kind) => observed(assetId, { misconfiguration: { check: 'tls-pqc', kind, port: 443 } })),
      observed(assetId, { technique: { expectationType: 'detection', platform: 'EDR', scenario: 'scenario-a' } }),
      observed(assetId, { technique: { expectationType: 'prevention', platform: null, scenario: 'scenario-a' } }),
      observed(assetId, { technique: { expectationType: 'detection', platform: LONG_FAMILY, scenario: 'scenario-a' } }),
      observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: 'GitHub:\tOpen  S3 bucket' } }),
    ]);

    const filed = await db.execute<{ kind: string, identifier: string, triggerKind: string, triggerIdentifier: string }>(sql`
      select f.kind, f.identifier, d.kind as "triggerKind", d.identifier as "triggerIdentifier"
      from asset_evidence e
      join finding_definitions f on f.id = e.definition_id
      left join cve c on c.id = e.cve_id
      left join mitre_techniques t on t.id = e.mitre_technique_id
      cross join lateral finding_definition_of(e.id, e.cve_id, c.cve_id, t.external_id, t.name, e.expectation_type, e.security_platform_type,
        e.misconfiguration_check, e.misconfiguration_kind, e.misconfiguration_detail) d
      where e.supporting_asset_id = ${assetId}`);
    expect(filed.rows).toHaveLength(12);
    for (const row of filed.rows) {
      expect({ kind: row.triggerKind, identifier: row.triggerIdentifier }).toEqual({ kind: row.kind, identifier: row.identifier });
    }
  });

  it('should file a finding written straight into the table with a long defence family under the definition its message files', async () => {
    const [messaged, inserted] = [await asset(), await asset()];
    await sync([observed(messaged, { technique: { expectationType: 'detection', platform: LONG_FAMILY, scenario: 'scenario-a' } })]);
    await db.insert(assetEvidence).values([{
      id: uuidv7(), supportingAssetId: inserted, tenantId, mitreTechniqueId: TECHNIQUE_T1003, expectationType: 'detection', securityPlatformType: LONG_FAMILY,
    }]);

    const [first, second] = [(await definitionsOfFindings(messaged))[0].definitionId, (await definitionsOfFindings(inserted))[0].definitionId];
    expect(second).toBe(first);
    expect((await definitions()).map(({ identifier, testsFamily }) => ({ identifier, testsFamily }))).toEqual([
      { identifier: `T1003:detection:${fitDefenceFamily(LONG_FAMILY)}`, testsFamily: fitDefenceFamily(LONG_FAMILY) },
    ]);
  });

  it('should fold a name in the database as the service folds it', async () => {
    const names = ['  Directory \t\n LISTING ', 'GitHub: js/SQL-Injection', 'ÉCHEC\u00a0TLS  Ünïcode', 'a\u000bb\fc\rd', '\t  ', 'İstanbul ΣΑΣ'];
    const codes = [null, '', '  T1059:detection:EDR\t', 'hybrid_key_exchange'];
    const pairs = codes.flatMap((code) => names.map((name) => ({ code, name })));

    const folded = await db.execute<{ identifier: string | null }>(sql`
      select finding_definition_identifier(p.code, p.name) as identifier
      from jsonb_to_recordset(${JSON.stringify(pairs.map((pair, n) => ({ ...pair, n })))}::jsonb) as p(code text, name text, n int)
      order by p.n`);

    expect(folded.rows.map((row) => row.identifier)).toEqual(pairs.map(({ code, name }) => findingDefinitionIdentifier(code, name)));
  });

  it('should cut a long defence family in the database as the service cuts it', async () => {
    const families = ['EDR', 'x'.repeat(256), 'x'.repeat(257), LONG_FAMILY, `${'y'.repeat(246)}🛡🛡${'z'.repeat(20)}`, `${'é'.repeat(200)}${'🛡'.repeat(60)}`];

    const fitted = await db.execute<{ family: string }>(sql`
      select fit_defence_family(p.family) as family
      from jsonb_to_recordset(${JSON.stringify(families.map((family, n) => ({ family, n })))}::jsonb) as p(family text, n int)
      order by p.n`);

    expect(fitted.rows.map((row) => row.family)).toEqual(families.map(fitDefenceFamily));
  });

  it('should merge, as the migration that dropped the namespace did, three definitions folding to one key and the values a person removed from them', async () => {
    const assetIds = [await asset(), await asset(), await asset()];
    const [dit, pki] = await Promise.all(['DIT', 'PKI'].map(async (externalId) =>
      (await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, externalId)))[0].id));
    const held = [
      { id: uuidv7(), identifier: 'openaev:directory listing', name: 'Directory listing' },
      { id: uuidv7(), identifier: 'xtm-one:directory listing', name: 'DIRECTORY  listing' },
      { id: uuidv7(), identifier: 'github:directory listing', name: ' directory listing' },
    ];
    for (const definition of held) {
      await db.insert(findingDefinitions).values([{ ...definition, tenantId, kind: 'misconfiguration' }]);
    }
    const [survivor, second, third] = held.map((definition) => definition.id);
    // One asset each: an asset holds one finding per definition, and the three become one.
    await db.insert(assetEvidence).values(held.map(({ id, name }, index) => ({
      id: uuidv7(), supportingAssetId: assetIds[index], tenantId, misconfigurationCheck: 'openaev-weakness' as const, misconfigurationKind: 'openaev_weakness' as const,
      misconfigurationDetail: name, definitionId: id,
    })));
    await db.insert(findingDefinitionMappingRemovals).values([
      { id: uuidv7(), tenantId, definitionId: second, capabilityId: dit, techniqueExternalId: null },
      { id: uuidv7(), tenantId, definitionId: third, capabilityId: dit, techniqueExternalId: null },
      { id: uuidv7(), tenantId, definitionId: second, capabilityId: dit, techniqueExternalId: 'T1557' },
      { id: uuidv7(), tenantId, definitionId: third, capabilityId: dit, techniqueExternalId: 'T1557' },
      { id: uuidv7(), tenantId, definitionId: third, capabilityId: pki, techniqueExternalId: null },
    ]);
    await db.insert(findingDefinitionMappingChanges).values([second, third].map((definitionId) => ({
      id: uuidv7(), tenantId, definitionId, capabilityId: dit, change: 'removed' as const, cause: 'removed_by_user' as const,
    })));

    await db.transaction(async (tx) => {
      for (const statement of definitionMerge()) {
        await tx.execute(sql.raw(statement));
      }
    });

    expect((await definitions()).map(({ id, identifier }) => ({ id, identifier }))).toEqual([{ id: survivor, identifier: 'directory listing' }]);
    expect((await Promise.all(assetIds.map(definitionsOfFindings))).flat().map((row) => row.definitionId)).toEqual([survivor, survivor, survivor]);
    expect((await db.select({ definitionId: findingDefinitionMappingRemovals.definitionId, capabilityId: findingDefinitionMappingRemovals.capabilityId, technique: findingDefinitionMappingRemovals.techniqueExternalId })
      .from(findingDefinitionMappingRemovals)).toSorted((a, b) => `${a.capabilityId}${a.technique}`.localeCompare(`${b.capabilityId}${b.technique}`)))
      .toEqual([
        { definitionId: survivor, capabilityId: dit, technique: 'T1557' },
        { definitionId: survivor, capabilityId: dit, technique: null },
        { definitionId: survivor, capabilityId: pki, technique: null },
      ].toSorted((a, b) => `${a.capabilityId}${a.technique}`.localeCompare(`${b.capabilityId}${b.technique}`)));
    expect((await db.select({ definitionId: findingDefinitionMappingChanges.definitionId }).from(findingDefinitionMappingChanges)).map((row) => row.definitionId))
      .toEqual([survivor, survivor]);
  });

  describe('a row the filing rule cannot place', () => {
    it('should be answered by the service, filing nothing', async () => {
      const assetId = await asset();

      const answers = await services.withOrigin(connectorOrigin).supportingAssets.applyObservations(connectorId, [
        observed(assetId, { misconfiguration: { check: 'tls-pqc', kind: 'handshake_failed', port: 443 } }),
        observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: '  ' } }),
      ]);

      expect(answers.map(({ answer }) => answer)).toEqual([{ outcome: 'asset_unknown' }, { outcome: 'refused', reason: 'subject_missing' }]);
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

  it('should have the migration delete, before its backfill, the tls-pqc findings no definition files', async () => {
    const assetId = await asset();
    const filed: Array<MisconfigurationKind> = [...TLS_PQC_CHECK_KINDS, UNRECOGNISED_LINE_KIND];
    await sync(filed.map((kind) => observed(assetId, { misconfiguration: { check: 'tls-pqc', kind, port: 443 } })));
    const [{ id: definitionId }] = await definitions();
    const rollback = new Error('rollback');
    const unfiledAssetIds = [await asset(), await asset()];

    await expect(db.transaction(async (tx) => {
      await tx.execute(sql`ALTER TABLE asset_evidence DISABLE TRIGGER asset_evidence_file_definition`);
      await tx.insert(assetEvidence).values((['handshake_failed', 'not_checked'] as const).map((kind, index) => ({
        id: uuidv7(), supportingAssetId: unfiledAssetIds[index], tenantId, misconfigurationCheck: 'tls-pqc' as const, misconfigurationKind: kind, misconfigurationPort: 443, definitionId,
      })));
      await tx.execute(sql.raw(legacyTlsPqcDelete()));
      const kept = await tx.select({ kind: assetEvidence.misconfigurationKind }).from(assetEvidence).where(inArray(assetEvidence.supportingAssetId, [assetId, ...unfiledAssetIds]));
      expect(kept.map((row) => row.kind).toSorted()).toEqual(filed.toSorted());
      throw rollback;
    })).rejects.toBe(rollback);
  });

  it('should keep one definition per kind and identifier within a tenant, and each tenant its own', async () => {
    const assetId = await asset();
    const other = await createTenantWithAdmin(services);
    const otherAssetId = await asset(other.origin);
    await sync([observed(assetId, { misconfiguration: { check: 'openaev-weakness', kind: 'openaev_weakness', detail: 'Directory listing' } })]);
    await db.insert(assetEvidence).values([{
      id: uuidv7(), supportingAssetId: otherAssetId, tenantId: other.tenantId, misconfigurationCheck: 'openaev-weakness', misconfigurationKind: 'openaev_weakness', misconfigurationDetail: 'Directory listing',
    }]);

    const [ours] = await definitions();
    await expect(db.insert(findingDefinitions).values([{
      id: uuidv7(), tenantId, kind: 'misconfiguration', identifier: 'directory listing', name: 'Directory listing',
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
    await sync([observed(assetId, { cve: 'CVE-2026-0003' })]);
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
      await createTestServices(tx).withOrigin(connectorOrigin).supportingAssets.applyObservations(connectorId, [
        weakness(first, 'Beta'), weakness(held, 'Held'), weakness(third, 'Alpha'),
      ]);
    });
    let secondSync: Promise<void> | undefined;
    try {
      await untilBlockedOn(() => firstPid, holderPid);
      let secondPid: number | undefined;
      secondSync = db.transaction(async (tx) => {
        secondPid = await backendPid(tx);
        await createTestServices(tx).withOrigin(connectorOrigin).supportingAssets.applyObservations(connectorId, [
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
