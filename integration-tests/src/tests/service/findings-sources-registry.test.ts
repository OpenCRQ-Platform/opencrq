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

/** What a source of findings must not import: a finding table, a database handle, a way around the policies. */
const FORBIDDEN_NAMES = new Set(['assetEvidence', 'assetEvidenceSources', 'findingDefinitions', 'rawDb', 'DrizzleDB', 'Transaction', 'dbEngine', 'createServices']);
const FORBIDDEN_MODULES = [/^drizzle-orm/, /^pg$/, /\/db$/, /db-engine/, /supporting-assets\/(schema|repository|service)$/];

const sourceFiles = (dir: string): Array<string> => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .map((file) => relative(ROOT, join(ROOT, dir, file)).replaceAll('\\', '/'));
const FILES = [...sourceFiles('back/src'), ...sourceFiles('module/src')];
const textOf = (file: string) => readFileSync(join(ROOT, file), 'utf8');

/** Every name a file imports, with the module it comes from. */
const importsOf = (text: string) => [...text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*'([^']+)'/g)]
  .flatMap(([, names = '', from = '']) => names.split(',')
    .map((name) => name.replace(/^\s*type\s+/, '').split(/\s+as\s+/)[0]?.trim() ?? '')
    .filter((name) => name !== '')
    .map((name) => ({ name, from })));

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
      const forbidden = importsOf(textOf(files[0]!))
        .filter(({ name: imported, from }) => FORBIDDEN_NAMES.has(imported) || FORBIDDEN_MODULES.some((pattern) => pattern.test(from)));
      expect(forbidden).toEqual([]);
    });

    it('holds every source whose messages a connector or a seeder applies', () => {
      const registered = new Set(SOURCE_NAMES.map((name) => FINDINGS_SOURCES[name].name));
      const unregistered = FILES
        .filter((file) => file !== WRITER && /\.applyObservations\(/.test(textOf(file)))
        .filter((file) => !importsOf(textOf(file)).some(({ name }) => registered.has(name)));
      expect(unregistered).toEqual([]);
    });
  });

  describe('what a source sends', () => {
    let tenantId: string;
    let adminOrigin: EventOrigin;
    let adminUserId: string;
    let assetId: string;
    let techniqueRowId: string;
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
      [{ id: techniqueRowId }] = await db.select({ id: mitreTechniques.id }).from(mitreTechniques).where(eq(mitreTechniques.externalId, 'T1059.001'));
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
        await APPLY['xtm-one-push'](findingsSourceReads({ assetId, techniqueRowId })['xtm-one-push']);
        return services.withOrigin(adminOrigin).supportingAssets.withdrawPushedEvidence([...read.findings]);
      },
      'manual-entry': async (read) => {
        for (const entry of read) {
          await services.withOrigin(adminOrigin).supportingAssets.createEvidence({
            id: uuidv7(),
            supportingAssetId: entry.assetId,
            cve: entry.cveCode === null ? null : { publishedId: entry.cveCode },
            mitreTechniqueId: entry.mitreTechniqueId,
            expectationType: entry.expectationType,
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

    it.each(SOURCE_NAMES)('%s files through the service the observations its messages describe', async (name) => {
      const read = findingsSourceReads({ assetId, techniqueRowId })[name];
      const source: (read: never) => ReadonlyArray<ObservationMessage> = FINDINGS_SOURCES[name];
      const apply: (read: never) => Promise<unknown> = APPLY[name];
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- each read is typed against its own source by `findingsSourceReads`
      const messages = source(read as never);

      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- as above
      await apply(read as never);

      if (name === 'manual-entry') {
        // A person's finding is keyed by the id the service gives its observation, not by the read.
        const manual = await db.select({ status: assetEvidenceSources.status }).from(assetEvidenceSources)
          .where(and(eq(assetEvidenceSources.tenantId, tenantId), eq(assetEvidenceSources.origin, 'manual')));
        expect(manual).toEqual(messages.map(() => ({ status: 'open' })));
        return;
      }
      const stored = await observationsOf(messages.map((message) => message.id));
      expect(stored.toSorted((a, b) => (a.id ?? '').localeCompare(b.id ?? ''))).toMatchObject(described(messages).toSorted((a, b) => a.id.localeCompare(b.id)));
    });
  });
});
