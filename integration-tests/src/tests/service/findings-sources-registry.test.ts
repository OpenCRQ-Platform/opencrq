import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { FINDINGS_SOURCES } from '@app/back/src/features/findings-sources';
import { findingsSourceReads } from '@app/back/src/features/findings-sources-fixtures';
import type { EventOrigin, ObservationMessage } from '@app/module';
import { assetEvidenceSources, mitreTechniques } from '@app/module';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const ROOT = join(import.meta.dirname, '../../../..');
/** The one module allowed to write findings, which applies what the sources send. */
const WRITER = 'module/src/modules/supporting-assets/service.ts';

type SourceName = keyof typeof FINDINGS_SOURCES;
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the keys of the registry, which Object.keys types as strings
const SOURCE_NAMES = Object.keys(FINDINGS_SOURCES) as Array<SourceName>;

/**
 * Every method of the supporting assets service that writes a finding, an observation, a finding
 * definition or a finding's state. A file naming one is a caller of a registered source or is
 * declared in `OTHER_WRITERS`.
 */
const FINDING_WRITES = [
  'applyObservations',
  'applyOutsideMessages',
  'applyStatement',
  'createEvidence',
  'dismissEvidence',
  'markEvidenceApplicable',
  'resetEvidenceState',
  'deleteEvidence',
  'upsertPushedEvidence',
  'withdrawPushedEvidence',
  'refreshEvidenceSources',
  'dedupeTenantAssets',
];

/** The files that write findings without a registered source, each with its reason: a new one is declared here. */
const OTHER_WRITERS: Readonly<Record<string, string>> = {
  'back/src/features/observations-api/observations-deps.ts':
    'an outside connector posts the message itself: there is no adapter to register, the service validates and applies it as sent',
  'back/src/features/app-router/supporting-assets/supporting-assets-router.ts':
    'a person\'s finding and decisions, and the XTM One push and withdrawal, whose adapter the service runs itself',
  'back/src/features/openaev-sync/cve-findings-transaction.ts':
    'types the services a CVE step of the OpenAEV sync is handed, the step sending the OpenAEV vulnerabilities source\'s messages',
  'back/src/features/openaev-sync/openaev-retirement.ts':
    'statements closing what OpenAEV no longer reports: a statement names scopes, never a finding',
};

/** What a source of findings must not import: a finding table, a database handle, a way around the policies. */
const FORBIDDEN_NAMES = new Set(['assetEvidence', 'assetEvidenceSources', 'findingDefinitions', 'rawDb', 'DrizzleDB', 'Transaction', 'dbEngine', 'createServices']);
const FORBIDDEN_MODULES = [/^drizzle-orm/, /^pg$/, /\/db$/, /db-engine/, /supporting-assets\/(schema|repository|service)$/];

const sourceFiles = (dir: string): Array<string> => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .map((file) => relative(ROOT, join(ROOT, dir, file)).replaceAll('\\', '/'));
const FILES = [...sourceFiles('back/src'), ...sourceFiles('module/src')];
const texts = new Map<string, string>();
const textOf = (file: string): string => {
  const text = texts.get(file) ?? readFileSync(join(ROOT, file), 'utf8');
  texts.set(file, text);
  return text;
};

/** Every name a file imports, with the module it comes from. */
const importsOf = (text: string) => [...text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*'([^']+)'/g)]
  .flatMap(([, names = '', from = '']) => names.split(',')
    .map((name) => name.replace(/^\s*type\s+/, '').split(/\s+as\s+/)[0]?.trim() ?? '')
    .filter((name) => name !== '')
    .map((name) => ({ name, from })));

/** A file's text without its comments, where a method's name says nothing about who calls it. */
const codeOf = (file: string) => textOf(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const WRITE_NAMES = new RegExp(`\\b(${FINDING_WRITES.join('|')})\\b`);
const namesWrite = (file: string) => WRITE_NAMES.test(codeOf(file));

/** A registered source's name in its own file, the file that declares it. */
const definitionOf = (name: SourceName) => {
  const identifier = FINDINGS_SOURCES[name].name;
  const files = FILES.filter((file) => new RegExp(`export const ${identifier}\\b`).test(textOf(file)));
  return { identifier, files };
};

describe('the registry of sources of findings', () => {
  describe('what a source may reach', () => {
    it.each(SOURCE_NAMES)('%s is declared in a file that imports no finding table and no database handle', (name) => {
      const { files } = definitionOf(name);
      expect(files).toHaveLength(1);
      const forbidden = importsOf(textOf(files[0]))
        .filter(({ name: imported, from }) => FORBIDDEN_NAMES.has(imported) || FORBIDDEN_MODULES.some((pattern) => pattern.test(from)));
      expect(forbidden).toEqual([]);
    });

    it('holds every source whose messages a connector or a seeder sends to a method writing findings', () => {
      const service = textOf(WRITER);
      expect(FINDING_WRITES.filter((method) => !new RegExp(`^  ${method}: async`, 'm').test(service))).toEqual([]);
      const registered = new Set(SOURCE_NAMES.map((name) => FINDINGS_SOURCES[name].name));
      const writers = FILES.filter((file) => file !== WRITER && namesWrite(file));
      const undeclared = writers
        .filter((file) => !(file in OTHER_WRITERS))
        .filter((file) => !importsOf(textOf(file)).some(({ name }) => registered.has(name)));
      expect(undeclared).toEqual([]);
      expect(Object.keys(OTHER_WRITERS).filter((file) => !writers.includes(file))).toEqual([]);
    });
  });

  describe('what a source sends', () => {
    let tenantId: string;
    let adminOrigin: EventOrigin;
    let adminUserId: string;
    let assetId: string;
    let connectors: Record<'microsoft_graph' | 'openaev', { origin: EventOrigin, id: string }>;

    beforeEach(async () => {
      await truncateAllTables(db);
      const setup = await createTenantWithAdmin(services);
      ({ tenantId, origin: adminOrigin, userId: adminUserId } = setup);
      const connectorOf = async (integration: 'microsoft_graph' | 'openaev') => {
        const serviceAccountId = uuidv7();
        await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: `${integration} bot` });
        await services.withOrigin(adminOrigin).integrationSettings.configureIntegration(integration, serviceAccountId);
        const origin: EventOrigin = { type: 'connector', serviceAccountId, tenantId };
        return { origin, id: (await services.withOrigin(origin).integrationSettings.getConnectorId(integration))! };
      };
      connectors = { microsoft_graph: await connectorOf('microsoft_graph'), openaev: await connectorOf('openaev') };
      const assetIds = await services.withOrigin(connectors.openaev.origin).supportingAssets.bulkUpsertAssets([{
        name: 'pay-gw-01', exposure: 'internet_facing', categoryId: 'host', connectorId: connectors.openaev.id, source: 'openaev',
        sourceAssetId: 'oaev-asset-7', criticality: 'high', firstSeenAt: new Date(), lastSeenAt: new Date(),
        properties: { family: 'machine', hostname: 'pay-gw-01.acme.example' },
      }]);
      assetId = assetIds.get('oaev-asset-7')!;
      await services.withOrigin(connectors.microsoft_graph.origin).cve.upsertDefenderReports([{ cveId: 'CVE-2024-38063', cvss: null, isExploitAvailable: null }]);
    });

    const observationsOf = (ids: ReadonlyArray<string>) => db.select({
      id: assetEvidenceSources.sourceFindingId,
      status: assetEvidenceSources.status,
      result: assetEvidenceSources.result,
      subSource: assetEvidenceSources.subSource,
      scope: assetEvidenceSources.scope,
    }).from(assetEvidenceSources).where(eq(assetEvidenceSources.tenantId, tenantId))
      .then((rows) => rows.filter((row) => ids.includes(row.id ?? '')));
    // A closing names no scope: it moves the status of the observation its opening scoped.
    const described = (messages: ReadonlyArray<ObservationMessage>) => messages.map((message) => ({
      id: message.id,
      status: message.status ?? 'open',
      result: message.result ?? null,
      subSource: message.subSource ?? null,
      ...(message.scope === undefined ? {} : { scope: message.scope }),
    }));

    /** How the platform applies each source's messages: through the service that writes findings, and nothing else. */
    const APPLY: { [Name in SourceName]: (read: Parameters<(typeof FINDINGS_SOURCES)[Name]>[0]) => Promise<unknown> } = {
      'xtm-one-push': (read) => services.withOrigin(adminOrigin).supportingAssets.upsertPushedEvidence([...read]),
      'xtm-one-withdrawal': async (read) => {
        await APPLY['xtm-one-push'](findingsSourceReads({ assetId })['xtm-one-push']);
        return services.withOrigin(adminOrigin).supportingAssets.withdrawPushedEvidence([...read.findings]);
      },
      'manual-entry': async (read) => {
        for (const entry of read) {
          const [technique] = entry.technique === null ? [] : await db.select({ id: mitreTechniques.id }).from(mitreTechniques).where(eq(mitreTechniques.externalId, entry.technique.externalId));
          await services.withOrigin(adminOrigin).supportingAssets.createEvidence({
            id: uuidv7(),
            supportingAssetId: entry.assetId,
            cve: entry.cveCode === null ? null : { publishedId: entry.cveCode },
            mitreTechniqueId: technique?.id ?? null,
            expectationType: entry.technique?.expectationType ?? null,
            userId: adminUserId,
          });
        }
      },
      'microsoft-defender-vulnerabilities': (read) => applied('microsoft_graph', FINDINGS_SOURCES['microsoft-defender-vulnerabilities'](read)),
      'openaev-vulnerabilities': (read) => applied('openaev', FINDINGS_SOURCES['openaev-vulnerabilities'](read)),
      'openaev-weaknesses': (read) => applied('openaev', FINDINGS_SOURCES['openaev-weaknesses'](read)),
      'openaev-tls-pqc-checks': (read) => applied('openaev', FINDINGS_SOURCES['openaev-tls-pqc-checks'](read)),
      'openaev-techniques': (read) => applied('openaev', FINDINGS_SOURCES['openaev-techniques'](read)),
      'openaev-legacy-techniques': (read) => applied('openaev', FINDINGS_SOURCES['openaev-legacy-techniques'](read)),
      'openaev-legacy-vulnerabilities': (read) => applied('openaev', FINDINGS_SOURCES['openaev-legacy-vulnerabilities'](read)),
      'platform-seed-defender-vulnerabilities': (read) => applied('microsoft_graph', FINDINGS_SOURCES['platform-seed-defender-vulnerabilities'](read)),
      'platform-seed-technique-tests': (read) => applied('openaev', FINDINGS_SOURCES['platform-seed-technique-tests'](read)),
      'platform-seed-tls-pqc-checks': (read) => applied('openaev', FINDINGS_SOURCES['platform-seed-tls-pqc-checks'](read)),
    };
    const applied = async (connector: keyof typeof connectors, messages: ReadonlyArray<ObservationMessage>) => {
      const answers = await services.withOrigin(connectors[connector].origin).supportingAssets.applyObservations(connectors[connector].id, messages);
      expect(answers.map(({ answer }) => answer.outcome)).toEqual(messages.map(() => 'accepted'));
    };

    it('refuses a write dated in the past outside the platform seed', async () => {
      const dated = { at: new Date('2026-01-01T00:00:00Z') };
      const openaev = services.withOrigin(connectors.openaev.origin).supportingAssets;
      const admin = services.withOrigin(adminOrigin).supportingAssets;
      const refusal = 'Only the platform seed dates a finding write in the past';
      await expect(openaev.applyObservations(connectors.openaev.id, [], dated)).rejects.toThrow(refusal);
      await expect(openaev.applyStatement({ connectorId: connectors.openaev.id, pairs: [], asOf: dated.at, reason: 'Walked' }, dated)).rejects.toThrow(refusal);
      await expect(admin.createEvidence({ id: uuidv7(), supportingAssetId: assetId, cve: { publishedId: 'CVE-2024-38063' }, userId: adminUserId }, dated)).rejects.toThrow(refusal);
      await expect(admin.dismissEvidence({ evidenceId: uuidv7(), dismissalType: 'false_positive', reasonCode: 'not_applicable', reason: 'Decommissioned.' }, dated)).rejects.toThrow(refusal);
      expect(await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources).where(eq(assetEvidenceSources.tenantId, tenantId))).toEqual([]);
    });

    it.each(SOURCE_NAMES)('%s files through the service the observations its messages describe', async (name) => {
      const read = findingsSourceReads({ assetId })[name];
      const source: (read: never) => ReadonlyArray<ObservationMessage> = FINDINGS_SOURCES[name];
      const apply: (read: never) => Promise<unknown> = APPLY[name];
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- each read is typed against its own source by `findingsSourceReads`
      const messages = source(read as never);

      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- as above
      await apply(read as never);

      if (name === 'manual-entry') {
        // A person's finding is keyed by the id the service gives its observation, not by the read.
        const manual = await db.select({ status: assetEvidenceSources.status, result: assetEvidenceSources.result, source: assetEvidenceSources.source }).from(assetEvidenceSources)
          .where(and(eq(assetEvidenceSources.tenantId, tenantId), eq(assetEvidenceSources.origin, 'manual')));
        const byResult = (a: { result: string | null }, b: { result: string | null }) => (a.result ?? '').localeCompare(b.result ?? '');
        expect(manual.toSorted(byResult)).toEqual(described(messages).map(({ status, result }) => ({ status, result, source: 'manual' })).toSorted(byResult));
        return;
      }
      const stored = await observationsOf(messages.map((message) => message.id));
      expect(stored.toSorted((a, b) => (a.id ?? '').localeCompare(b.id ?? ''))).toMatchObject(described(messages).toSorted((a, b) => a.id.localeCompare(b.id)));
    });
  });
});
