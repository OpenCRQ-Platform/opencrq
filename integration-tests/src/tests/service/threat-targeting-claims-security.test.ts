import type { EventOrigin, ParsedThreatInput } from '@app/module';
import { schema, THREAT_RELEVANCE_DEFAULTS, threatAnalyses, threatAnalysesRepository } from '@app/module';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { buildParsedEntry } from '../../helpers/threat-analyses-fixtures';
import { db, pool } from '../../setup/db';
import { createTestServices, repositoryContextOf, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const TLP_RED = 'marking-definition--5e57c739-391a-4eb3-b6be-7d15ca92d5ed';
const MARKED_ID = 'intrusion-set--55555555-5555-4555-8555-555555555551';
const UNMARKED_ID = 'intrusion-set--55555555-5555-4555-8555-555555555552';
const FOREIGN_ID = 'intrusion-set--55555555-5555-4555-8555-555555555553';
const GATE = THREAT_RELEVANCE_DEFAULTS.confidenceGate;

// The fixture targets France and the Defense sector, both above the confidence gate.
const mirrored = (stixId: string, name: string, markingRefs: Array<string>): ParsedThreatInput => {
  const entry = buildParsedEntry('initial');
  return { ...entry, threat: { ...entry.threat, stixId, name, mitreGroupId: null, markingRefs } };
};

/**
 * The targeting reads take a threat's claims through the threat the secured view admits, not
 * through the claims' own views: a claim of a threat the reader may not see, for its markings or
 * its tenant, must never count as a match.
 */
describe('Targeting claims follow their threat', () => {
  let adminOrigin: Extract<EventOrigin, { type: 'client' }>;
  let franceId: string;
  let defenseId: string;
  let markedId: string;
  let unmarkedId: string;
  let foreignId: string;

  const as = (markings: ReadonlyArray<string>): EventOrigin => ({ ...adminOrigin, markings });
  const idOf = async (stixId: string): Promise<string> =>
    (await db.select({ id: threatAnalyses.id }).from(threatAnalyses).where(eq(threatAnalyses.stixId, stixId)))[0].id;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    await services.withOrigin(adminOrigin).threatAnalyses.ingestBundle([
      mirrored(MARKED_ID, 'Marked Actor', [TLP_RED]),
      mirrored(UNMARKED_ID, 'Unmarked Actor', []),
    ], setup.tenantId, 'connector');
    const foreign = await createTenantWithAdmin(services);
    await services.withOrigin(foreign.origin).threatAnalyses.ingestBundle([mirrored(FOREIGN_ID, 'Foreign Actor', [])], foreign.tenantId, 'connector');

    const scoped = services.withOrigin(adminOrigin);
    franceId = (await scoped.countries.getCountries()).find((country) => country.name === 'France')!.id;
    defenseId = (await scoped.sectors.getSectors()).find((sector) => sector.name === 'Defense')!.id;
    [markedId, unmarkedId, foreignId] = await Promise.all([idOf(MARKED_ID), idOf(UNMARKED_ID), idOf(FOREIGN_ID)]);
  });

  const pairsFor = async (origin: EventOrigin, analysisIds: Array<string>) =>
    (await threatAnalysesRepository.findTargetingClaimPairs(repositoryContextOf(db, origin), {
      analysisIds, countryIds: [franceId], sectorIds: [defenseId], gate: GATE,
    })).map((pair) => `${pair.analysisId}:${pair.kind}:${pair.targetId}`).sort();

  const relevantFor = async (origin: EventOrigin, analysisIds: Array<string>) =>
    (await threatAnalysesRepository.findRelevantForScenario(repositoryContextOf(db, origin), {
      analysisIds, countryIds: [franceId], sectorIds: [defenseId], gate: GATE,
    })).map((row) => ({ id: row.id, countryMatch: Boolean(row.countryMatch), sectorMatch: Boolean(row.sectorMatch) }))
      .sort((a, b) => a.id.localeCompare(b.id));

  // Through the claim views, each claim's threat is looked up again per claim: the cost these reads avoid.
  it('should read the claims without looking up each claim\'s threat again', async () => {
    const statements: Array<string> = [];
    const logged = drizzle(pool, {
      schema,
      logger: {
        logQuery: (query) => {
          statements.push(query);
        },
      },
    });
    const context = repositoryContextOf(logged, as([]));
    const params = { analysisIds: [unmarkedId], countryIds: [franceId], sectorIds: [defenseId], gate: GATE };
    await threatAnalysesRepository.findTargetingClaimPairs(context, params);
    await threatAnalysesRepository.findRelevantForScenario(context, params);

    expect(statements).toHaveLength(2);
    for (const statement of statements) {
      expect(statement).not.toContain('threat_analyses as marked');
    }
  });

  it('should match the claims of a marked threat for a reader holding its marking', async () => {
    expect(await pairsFor(as([TLP_RED]), [markedId, unmarkedId])).toEqual([
      `${markedId}:country:${franceId}`, `${markedId}:sector:${defenseId}`,
      `${unmarkedId}:country:${franceId}`, `${unmarkedId}:sector:${defenseId}`,
    ].sort());
  });

  it('should never match the claims of a marked threat for a reader lacking its marking', async () => {
    expect(await pairsFor(as([]), [markedId, unmarkedId])).toEqual([
      `${unmarkedId}:country:${franceId}`, `${unmarkedId}:sector:${defenseId}`,
    ].sort());
  });

  it('should never match the claims of another tenant\'s threat', async () => {
    expect(await pairsFor(adminOrigin, [foreignId])).toEqual([]);
  });

  it('should list neither a hidden nor a foreign threat as relevant, and flag the visible one', async () => {
    expect(await relevantFor(as([]), [markedId, unmarkedId, foreignId])).toEqual([
      { id: unmarkedId, countryMatch: true, sectorMatch: true },
    ]);
    expect(await relevantFor(as([TLP_RED]), [markedId, unmarkedId, foreignId])).toEqual([
      { id: markedId, countryMatch: true, sectorMatch: true },
      { id: unmarkedId, countryMatch: true, sectorMatch: true },
    ].sort((a, b) => a.id.localeCompare(b.id)));
  });
});
