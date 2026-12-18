import type { EventOrigin, EvidenceHistoryOrigin, FindingListState } from '@app/module';
import { assetEvidence, assetEvidenceHistory, cve, findingScores, TECHNIQUE_T1003 } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { withDefinitions } from '../../helpers/finding-definitions';

const services = createTestServices(db);

const DAY_MS = 86_400_000;
const NOW = Date.now();
const daysAgo = (days: number) => new Date(NOW - days * DAY_MS);

const STATE_OF_ORIGIN: Record<EvidenceHistoryOrigin, 'applicable' | 'dismissed'> = {
  exposed: 'applicable',
  undetermined: 'dismissed',
  not_exposed: 'dismissed',
  no_longer_reported: 'dismissed',
  user: 'dismissed',
  reset: 'applicable',
  entered: 'applicable',
};

describe('The findings lists by list state', () => {
  let adminOrigin: EventOrigin;
  let adminTenantId: string;
  let assetId: string;

  const insertCve = async (cveId: string): Promise<string> => {
    const id = uuidv7();
    await db.insert(cve).values([{ id, tenantId: adminTenantId, cveId }]);
    return id;
  };

  const cveFinding = async (cveId: string): Promise<string> => {
    const id = uuidv7();
    await db.insert(assetEvidence).values(await withDefinitions([{ id, supportingAssetId: assetId, tenantId: adminTenantId, cveId: await insertCve(cveId) }]));
    return id;
  };

  const techniqueFinding = async (expectationType: 'prevention' | 'detection' = 'prevention'): Promise<string> => {
    const id = uuidv7();
    await db.insert(assetEvidence).values(await withDefinitions([{
      id, supportingAssetId: assetId, tenantId: adminTenantId, mitreTechniqueId: TECHNIQUE_T1003, expectationType,
    }]));
    return id;
  };

  const checkFinding = async (kind: 'no_tls13' | 'no_hybrid_key_exchange' | 'unrecognised_line' = 'no_tls13'): Promise<string> => {
    const id = uuidv7();
    await db.insert(assetEvidence).values(await withDefinitions([{
      id, supportingAssetId: assetId, tenantId: adminTenantId,
      misconfigurationCheck: 'tls-pqc', misconfigurationKind: kind,
    }]));
    return id;
  };

  const scoredCveFinding = async (cveId: string): Promise<string> => {
    const id = await cveFinding(cveId);
    await db.insert(findingScores).values([{ assetEvidenceId: id, tenantId: adminTenantId, score: 60, band: 'medium' }]);
    return id;
  };

  const listPage = (type: 'vulnerability' | 'misconfiguration' | 'attack_simulation' | 'compliance_check' | null, states: Array<FindingListState> | null = null) =>
    services.withOrigin(adminOrigin).findingScore.listScoredFindings({
      page: 1, limit: 50, state: null, states, source: null, type, mappedToOrganizationId: null, sortBy: 'score', sortDesc: true,
    });

  const weaknessFinding = async (check: 'reported-weakness' | 'reported-weakness', detail: string): Promise<string> => {
    const id = uuidv7();
    await db.insert(assetEvidence).values(await withDefinitions([{
      id, supportingAssetId: assetId, tenantId: adminTenantId,
      misconfigurationCheck: check, misconfigurationKind: check === 'reported-weakness' ? 'reported_weakness' : 'reported_weakness', misconfigurationDetail: detail,
    }]));
    return id;
  };

  /** One history row per cause, a day apart, oldest first: the order the stored fields derive from. */
  const recordCauses = (evidenceId: string, ...origins: Array<EvidenceHistoryOrigin>) => db.insert(assetEvidenceHistory).values(
    origins.map((origin, index) => ({
      id: uuidv7(),
      tenantId: adminTenantId,
      assetEvidenceId: evidenceId,
      state: STATE_OF_ORIGIN[origin],
      stateChangedAt: daysAgo(origins.length - index),
      origin,
      ...(origin === 'user' ? { dismissalType: 'risk_accepted' as const, dismissalReasonCode: 'wont_fix' as const, reason: 'Accepted' } : {}),
    })),
  );

  const stored = async (evidenceId: string) => (await db
    .select({ origin: assetEvidence.currentStateOrigin, reappearances: assetEvidence.reappearanceCount })
    .from(assetEvidence)
    .where(eq(assetEvidence.id, evidenceId)))[0];

  const listAsset = (states: Array<FindingListState> | null, search: string | null = null) =>
    services.withOrigin(adminOrigin).findingScore.listAssetFindings({
      supportingAssetId: assetId, page: 1, limit: 50, state: null, states, mitreTechniqueExternalId: null, expectationType: null,
      search, sortBy: 'score', sortDesc: true,
    });

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminTenantId = setup.tenantId;
    assetId = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
      id: assetId, name: 'srv-pay-gw-01', description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host',
    });
  });

  describe('the stored cause and reappearances', () => {
    it('should count a CVE reported again after it stopped being reported, each time', async () => {
      const id = await cveFinding('CVE-2024-6387');
      await recordCauses(id, 'exposed', 'no_longer_reported', 'exposed', 'no_longer_reported', 'exposed');

      expect(await stored(id)).toEqual({ origin: 'exposed', reappearances: 2 });
    });

    it('should count a check failed again after a run proved it held, never the runs themselves', async () => {
      const id = await checkFinding();
      await recordCauses(id, 'exposed', 'not_exposed', 'exposed', 'not_exposed');

      expect(await stored(id)).toEqual({ origin: 'not_exposed', reappearances: 1 });
    });

    it('should not count a finding a person set aside then handed back', async () => {
      const id = await cveFinding('CVE-2025-32463');
      await recordCauses(id, 'exposed', 'user', 'reset', 'exposed');

      expect(await stored(id)).toEqual({ origin: 'exposed', reappearances: 0 });
    });

    it('should forget the cause and the count with the history', async () => {
      const id = await cveFinding('CVE-2023-38545');
      await recordCauses(id, 'exposed', 'no_longer_reported', 'exposed');
      await db.delete(assetEvidenceHistory).where(eq(assetEvidenceHistory.assetEvidenceId, id));

      expect(await stored(id)).toEqual({ origin: null, reappearances: 0 });
    });
  });

  describe('the filter and its counts', () => {
    let applicable: string;
    let passedCheck: string;
    let resolvedCve: string;
    let silentCve: string;
    let setAside: string;

    beforeEach(async () => {
      applicable = await cveFinding('CVE-2024-6387');
      await recordCauses(applicable, 'exposed', 'no_longer_reported', 'exposed');
      passedCheck = await checkFinding();
      await recordCauses(passedCheck, 'exposed', 'not_exposed');
      resolvedCve = await cveFinding('CVE-2023-38408');
      await recordCauses(resolvedCve, 'exposed', 'no_longer_reported');
      // A source reports a CVE exposed or not at all: its silence is no proof the flaw was tested.
      silentCve = await cveFinding('CVE-2022-0778');
      await recordCauses(silentCve, 'exposed', 'not_exposed');
      setAside = await techniqueFinding();
      await recordCauses(setAside, 'exposed', 'not_exposed', 'user');
    });

    it('should read each finding in its list state, a person\'s decision over the source\'s', async () => {
      const page = await listAsset(null);

      expect(Object.fromEntries(page.items.map((row) => [row.evidenceId, row.listState]))).toEqual({
        [applicable]: 'applicable',
        [passedCheck]: 'passed',
        [resolvedCve]: 'resolved',
        [silentCve]: 'resolved',
        [setAside]: 'set_aside',
      });
      expect(page.items.find((row) => row.evidenceId === applicable)?.reappearanceCount).toBe(1);
    });

    it('should list the checked states only, the total adding their counts', async () => {
      const page = await listAsset(['applicable', 'resolved']);

      expect(page.items.map((row) => row.evidenceId).sort()).toEqual([applicable, resolvedCve, silentCve].sort());
      expect(page.total).toBe(3);
      expect(page.stateCounts).toEqual({ applicable: 1, undetermined: 0, passed: 1, resolved: 2, set_aside: 1 });
    });

    it('should count each state within the search, whatever states are checked', async () => {
      const page = await listAsset(['applicable'], 'CVE-202');

      expect(page.total).toBe(1);
      expect(page.stateCounts).toEqual({ applicable: 1, undetermined: 0, passed: 0, resolved: 2, set_aside: 0 });
    });

    it('should give the applicable findings tile the list\'s Applicable count under the same type, misconfigurations included', async () => {
      const failedCheck = await checkFinding('no_hybrid_key_exchange');
      await recordCauses(failedCheck, 'exposed');
      const failedTechnique = uuidv7();
      await db.insert(assetEvidence).values(await withDefinitions([{
        id: failedTechnique, supportingAssetId: assetId, tenantId: adminTenantId, mitreTechniqueId: TECHNIQUE_T1003, expectationType: 'detection',
      }]));
      await recordCauses(failedTechnique, 'exposed');
      const read = services.withOrigin(adminOrigin).findingScore;

      for (const type of [null, 'misconfiguration', 'attack_simulation', 'compliance_check', 'vulnerability'] as const) {
        const [tile, list] = await Promise.all([
          read.getFindingsPanelCounts(null, type),
          read.listScoredFindings({
            page: 1, limit: 50, state: null, states: ['applicable'], source: null, type, mappedToOrganizationId: null, sortBy: 'score', sortDesc: true,
          }),
        ]);
        expect({ type, tile: tile.findings }).toEqual({ type, tile: list.stateCounts.applicable });
      }
      expect((await read.getFindingsPanelCounts(null, 'attack_simulation')).findings).toBe(1);
      expect((await read.getFindingsPanelCounts(null, 'compliance_check')).findings).toBe(1);
      expect((await read.getFindingsPanelCounts(null, 'misconfiguration')).findings).toBe(0);
      expect((await read.getFindingsPanelCounts(null)).findings).toBe(2);
    });

    it('should count each state within the type and the source on the findings page', async () => {
      const page = await listPage('compliance_check', ['passed']);

      expect(page.items.map((row) => row.evidenceId)).toEqual([passedCheck]);
      expect(page.stateCounts).toEqual({ applicable: 0, undetermined: 0, passed: 1, resolved: 0, set_aside: 0 });
    });
  });

  describe('a closing of any source reads resolved, and only a test that holds reads passed', () => {
    let passedTechnique: string;
    let passedCheck: string;
    let fixedWeakness: string;
    let fixedOpenaevWeakness: string;
    let silentWeakness: string;

    beforeEach(async () => {
      passedTechnique = await techniqueFinding();
      await recordCauses(passedTechnique, 'exposed', 'not_exposed');
      passedCheck = await checkFinding();
      await recordCauses(passedCheck, 'exposed', 'not_exposed');
      fixedWeakness = await weaknessFinding('reported-weakness', 'codeql: js/sql-injection');
      await recordCauses(fixedWeakness, 'exposed', 'not_exposed');
      fixedOpenaevWeakness = await weaknessFinding('reported-weakness', 'TLS 1.0 enabled');
      await recordCauses(fixedOpenaevWeakness, 'exposed', 'not_exposed');
      silentWeakness = await weaknessFinding('reported-weakness', 'codeql: js/xss');
      await recordCauses(silentWeakness, 'exposed', 'no_longer_reported');
    });

    it('should read a weakness its source fixed or stopped reporting as resolved, a technique or tls-pqc pass as passed', async () => {
      const page = await listAsset(null);

      expect(Object.fromEntries(page.items.map((row) => [row.evidenceId, row.listState]))).toEqual({
        [passedTechnique]: 'passed',
        [passedCheck]: 'passed',
        [fixedWeakness]: 'resolved',
        [fixedOpenaevWeakness]: 'resolved',
        [silentWeakness]: 'resolved',
      });
    });

    it('should return the closings of every kind on Resolved, and the tests alone on Passed', async () => {
      expect((await listAsset(['resolved'])).items.map((row) => row.evidenceId).sort()).toEqual([fixedWeakness, fixedOpenaevWeakness, silentWeakness].sort());
      expect((await listAsset(['passed'])).items.map((row) => row.evidenceId).sort()).toEqual([passedTechnique, passedCheck].sort());
    });
  });

  describe('the type, read from the kind of the finding\'s definition', () => {
    let passedTechnique: string;
    let retiredTechnique: string;
    let passedCheck: string;
    let closedUnrecognisedLine: string;
    let fixedWeakness: string;
    let resolvedCve: string;
    let setAsideCve: string;

    beforeEach(async () => {
      passedTechnique = await techniqueFinding();
      await recordCauses(passedTechnique, 'exposed', 'not_exposed');
      retiredTechnique = await techniqueFinding('detection');
      await recordCauses(retiredTechnique, 'exposed', 'no_longer_reported');
      passedCheck = await checkFinding();
      await recordCauses(passedCheck, 'exposed', 'not_exposed');
      closedUnrecognisedLine = await checkFinding('unrecognised_line');
      await recordCauses(closedUnrecognisedLine, 'exposed', 'not_exposed');
      fixedWeakness = await weaknessFinding('reported-weakness', 'codeql: js/sql-injection');
      await recordCauses(fixedWeakness, 'exposed', 'not_exposed');
      resolvedCve = await scoredCveFinding('CVE-2023-38408');
      await recordCauses(resolvedCve, 'exposed', 'not_exposed');
      setAsideCve = await scoredCveFinding('CVE-2022-0778');
      await recordCauses(setAsideCve, 'exposed', 'user');
    });

    it('should type each finding by its definition, a technique test an attack simulation, a tls-pqc check a compliance check and its unrecognised line a misconfiguration', async () => {
      const page = await listAsset(null);

      expect(Object.fromEntries(page.items.map((row) => [row.evidenceId, [row.type, row.listState]]))).toEqual({
        [passedTechnique]: ['attack_simulation', 'passed'],
        [retiredTechnique]: ['attack_simulation', 'resolved'],
        [passedCheck]: ['compliance_check', 'passed'],
        [closedUnrecognisedLine]: ['misconfiguration', 'resolved'],
        [fixedWeakness]: ['misconfiguration', 'resolved'],
        [resolvedCve]: ['vulnerability', 'resolved'],
        [setAsideCve]: ['vulnerability', 'set_aside'],
      });
    });

    it('should narrow on each type, and count Passed for the tests alone', async () => {
      const [all, vulnerabilities, misconfigurations, attacks, checks] = await Promise.all([
        listPage(null), listPage('vulnerability'), listPage('misconfiguration'), listPage('attack_simulation'), listPage('compliance_check'),
      ]);

      expect(all.stateCounts).toEqual({ applicable: 0, undetermined: 0, passed: 2, resolved: 4, set_aside: 1 });
      expect(vulnerabilities.items.map((row) => row.evidenceId).sort()).toEqual([resolvedCve, setAsideCve].sort());
      expect(vulnerabilities.stateCounts).toEqual({ applicable: 0, undetermined: 0, passed: 0, resolved: 1, set_aside: 1 });
      expect(misconfigurations.items.map((row) => row.evidenceId).sort()).toEqual([closedUnrecognisedLine, fixedWeakness].sort());
      expect(misconfigurations.stateCounts).toEqual({ applicable: 0, undetermined: 0, passed: 0, resolved: 2, set_aside: 0 });
      expect(attacks.items.map((row) => row.evidenceId).sort()).toEqual([passedTechnique, retiredTechnique].sort());
      expect(attacks.stateCounts).toEqual({ applicable: 0, undetermined: 0, passed: 1, resolved: 1, set_aside: 0 });
      expect(checks.items.map((row) => row.evidenceId)).toEqual([passedCheck]);
      expect(checks.stateCounts).toEqual({ applicable: 0, undetermined: 0, passed: 1, resolved: 0, set_aside: 0 });
    });

    it('should sort on the kind of the definition', async () => {
      const page = await services.withOrigin(adminOrigin).findingScore.listScoredFindings({
        page: 1, limit: 50, state: null, states: null, source: null, type: null, mappedToOrganizationId: null, sortBy: 'kind', sortDesc: false,
      });

      expect(page.items.map((row) => row.type)).toEqual([
        'attack_simulation', 'attack_simulation', 'compliance_check', 'misconfiguration', 'misconfiguration', 'vulnerability', 'vulnerability',
      ]);
    });
  });
});
