import type { EventOrigin, loadOutcomeCounter } from '@app/module';
import {
  AttackOutcome_Espionage,
  AttackOutcome_HarvestNowDecryptLater,
  deriveSeedId,
  HARVEST_LABEL,
  HARVEST_LABEL_PROBABILITY,
  OUTCOME_COUNTER_OUTCOMES,
  OUTCOME_COUNTER_VERSION,
  parseThreatBundle,
  threatAnalyses,
  threatAnalysisOutcomeProbabilities,
} from '@app/module';
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const GROUP = 'intrusion-set--cccccccc-0000-4000-8000-000000000001';
const CAMPAIGN = 'campaign--cccccccc-0000-4000-8000-000000000002';
const SNIFFING = 'attack-pattern--cccccccc-0000-4000-8000-000000000010';
const PHISHING = 'attack-pattern--cccccccc-0000-4000-8000-000000000011';

const ESPIONAGE_DESCRIPTION = 'The group conducts cyber espionage campaigns against government and defense organizations to steal sensitive intelligence.';

const groupObject = (overrides: Record<string, unknown> = {}) => ({
  type: 'intrusion-set',
  id: GROUP,
  name: 'Quiet Listeners',
  description: ESPIONAGE_DESCRIPTION,
  resource_level: 'government',
  confidence: 90,
  ...overrides,
});

const campaignObject = (labels: Array<string>) => ({ type: 'campaign', id: CAMPAIGN, name: 'Operation Long Tap', confidence: 90, labels });

const techniqueObject = (id: string, externalId: string) => ({
  type: 'attack-pattern',
  id,
  name: externalId,
  external_references: [{ source_name: 'mitre-attack', external_id: externalId }],
});

const relationship = (id: string, relationshipType: string, sourceRef: string, targetRef: string) => ({
  type: 'relationship',
  id: `relationship--cccccccc-0000-4000-8000-0000000000${id}`,
  relationship_type: relationshipType,
  source_ref: sourceRef,
  target_ref: targetRef,
  confidence: 90,
});

const sniffingGroup = (overrides: Record<string, unknown> = {}) => [
  groupObject(overrides),
  techniqueObject(SNIFFING, 'T1040'),
  relationship('20', 'uses', GROUP, SNIFFING),
];

type OutcomeCounter = ReturnType<typeof loadOutcomeCounter>;

const bundleOf = (objects: Array<Record<string, unknown>>) => ({ type: 'bundle', id: 'bundle--cccccccc-0000-4000-8000-0000000000ff', objects });

const COUNTER_HARVEST = 0.05;

/** Gives Espionage the stated probability, the harvest outcome `COUNTER_HARVEST` and every other outcome 0.1, whatever the record. */
const counterWithEspionageAt = (espionage: number): OutcomeCounter => ({
  version: OUTCOME_COUNTER_VERSION,
  predict: () => OUTCOME_COUNTER_OUTCOMES.map((outcomeId) => {
    if (outcomeId === AttackOutcome_Espionage) {
      return espionage;
    }
    return outcomeId === AttackOutcome_HarvestNowDecryptLater ? COUNTER_HARVEST : 0.1;
  }),
});

describe('the actors likely to harvest encrypted data', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
  });

  const harvestOutcomeId = () => deriveSeedId(tenantId, AttackOutcome_HarvestNowDecryptLater);

  const ingest = async (objects: Array<Record<string, unknown>>, counter?: OutcomeCounter) => {
    const labelMoved: Array<string> = [];
    await services.withOrigin(adminOrigin).threatAnalyses.ingestBundle(parseThreatBundle(bundleOf(objects)), tenantId, 'stix-import', {
      counter,
      onHarvestLabelMoved: (stixId) => labelMoved.push(stixId),
    });
    return labelMoved;
  };

  const analysisOf = async (stixId: string) => {
    const row = (await db.select().from(threatAnalyses).where(and(eq(threatAnalyses.tenantId, tenantId), eq(threatAnalyses.stixId, stixId)))).at(0);
    if (!row) {
      throw new Error(`No threat for ${stixId}`);
    }
    return row;
  };

  const rowsOf = async (stixId: string) =>
    db.select().from(threatAnalysisOutcomeProbabilities).where(eq(threatAnalysisOutcomeProbabilities.analysisId, (await analysisOf(stixId)).id));

  const harvestRowOf = async (stixId: string) => (await rowsOf(stixId)).find((row) => row.attackOutcomeId === harvestOutcomeId());

  const admissionsOf = async (attackOutcomeId: string = harvestOutcomeId()) =>
    (await services.withOrigin(adminOrigin).threatAnalyses.getRelevantForScenario({ attackOutcomeId, countryIds: [], sectorIds: [] }))
      .items.map(({ stixId, kind, harvestAdmission }) => ({ stixId, kind, harvestAdmission }));

  const admittedStixIds = async (attackOutcomeId: string = harvestOutcomeId()) =>
    (await services.withOrigin(adminOrigin).threatAnalyses.getRelevantForScenario({ attackOutcomeId, countryIds: [], sectorIds: [] }))
      .items.map((item) => item.stixId).sort();

  describe('the rule', () => {
    it('admits a state-sponsored actor with a high Espionage probability that uses network sniffing, at that probability', async () => {
      await ingest(sniffingGroup(), counterWithEspionageAt(0.8));

      expect(await harvestRowOf(GROUP)).toMatchObject({ probability: 0.8, judged: false, judgedByLabel: false });
      expect(await admissionsOf()).toEqual([{ stixId: GROUP, kind: 'stix-import', harvestAdmission: 'rule' }]);
    });

    it('names the counter when it gives more than the rule', async () => {
      await ingest(sniffingGroup(), {
        version: OUTCOME_COUNTER_VERSION,
        predict: () => OUTCOME_COUNTER_OUTCOMES.map((outcomeId) => (outcomeId === AttackOutcome_HarvestNowDecryptLater ? 0.9 : 0.8)),
      });

      expect(await admissionsOf()).toEqual([{ stixId: GROUP, kind: 'stix-import', harvestAdmission: 'counter' }]);
    });

    it('says nothing of the harvest admission for another outcome', async () => {
      await ingest(sniffingGroup(), counterWithEspionageAt(0.8));

      expect(await admissionsOf(deriveSeedId(tenantId, AttackOutcome_Espionage))).toEqual([{ stixId: GROUP, kind: 'stix-import', harvestAdmission: null }]);
    });

    it('leaves the same profile without any of the six collection techniques to the counter', async () => {
      await ingest([groupObject(), techniqueObject(PHISHING, 'T1566'), relationship('21', 'uses', GROUP, PHISHING)], counterWithEspionageAt(0.8));

      expect((await harvestRowOf(GROUP))?.probability).toBe(COUNTER_HARVEST);
      expect(await admittedStixIds()).toEqual([]);
    });

    it('does not admit an actor that is not state sponsored', async () => {
      await ingest(sniffingGroup({ resource_level: 'organization' }), counterWithEspionageAt(0.8));

      expect((await analysisOf(GROUP)).actorClass).not.toBe('state_sponsored');
      expect(await admittedStixIds()).toEqual([]);
    });

    it('does not admit an actor whose Espionage probability is at or under the admission threshold', async () => {
      await ingest(sniffingGroup(), counterWithEspionageAt(0.5));

      expect(await admittedStixIds()).toEqual([]);
    });
  });

  describe('the analyst label', () => {
    it('admits a labelled intrusion set with a judged probability, whatever its profile and its evidence', async () => {
      await ingest([{ type: 'intrusion-set', id: GROUP, name: 'Quiet Listeners', confidence: 90, labels: [HARVEST_LABEL] }], counterWithEspionageAt(0.1));

      expect((await analysisOf(GROUP)).outcomeEvidenceSufficient).toBe(false);
      expect(await harvestRowOf(GROUP)).toMatchObject({ probability: HARVEST_LABEL_PROBABILITY, judged: true, judgedByLabel: true });
      expect(await admissionsOf()).toEqual([{ stixId: GROUP, kind: 'stix-import', harvestAdmission: 'label' }]);
    });

    it('passes a campaign label to the intrusion set it is attributed to, in the same bundle or in a later one', async () => {
      const attribution = relationship('22', 'attributed-to', CAMPAIGN, GROUP);
      await ingest([groupObject(), campaignObject([HARVEST_LABEL]), attribution]);
      expect(await harvestRowOf(GROUP)).toMatchObject({ probability: HARVEST_LABEL_PROBABILITY, judgedByLabel: true });

      expect(await ingest([campaignObject([]), attribution])).toEqual([GROUP]);
      await ingest([groupObject()]);
      expect(await harvestRowOf(GROUP)).toMatchObject({ judged: false, judgedByLabel: false });

      expect(await ingest([campaignObject([HARVEST_LABEL]), attribution])).toEqual([GROUP]);
      await ingest([groupObject()]);
      expect(await harvestRowOf(GROUP)).toMatchObject({ judgedByLabel: true });
      expect(await admittedStixIds()).toEqual([CAMPAIGN, GROUP].sort());
    });

    it('names the threats a retracted labelled campaign was attributed to', async () => {
      await ingest([groupObject(), campaignObject([HARVEST_LABEL]), relationship('22', 'attributed-to', CAMPAIGN, GROUP)]);

      const retraction = await services.withOrigin(adminOrigin).threatAnalyses.retractActors(tenantId, 'stix-import', [CAMPAIGN]);

      expect(retraction).toEqual({ retracted: 1, harvestLabelTargets: [GROUP] });
    });

    it('shows a probability the label gave as judged, naming the label', async () => {
      await ingest([{ type: 'intrusion-set', id: GROUP, name: 'Quiet Listeners', confidence: 90, labels: [HARVEST_LABEL] }], counterWithEspionageAt(0.1));
      const analysisId = (await analysisOf(GROUP)).id;

      const proof = await services.withOrigin(adminOrigin).threatAnalyses.getRelevanceProof({ analysisId, attackOutcomeId: harvestOutcomeId() });
      const scores = await services.withOrigin(adminOrigin).threatAnalyses.getOutcomeScoresForAnalysis(analysisId);

      expect(proof?.outcome).toMatchObject({ probability: HARVEST_LABEL_PROBABILITY, evidenceSufficient: true, judgedOn: null, judgedByLabel: HARVEST_LABEL });
      expect(scores.find((score) => score.attackOutcomeId === harvestOutcomeId()))
        .toMatchObject({ score: HARVEST_LABEL_PROBABILITY, judgedOn: null, judgedByLabel: HARVEST_LABEL });
      // The label judges this outcome alone: the counter's others, on a record without evidence, show nothing.
      expect(scores.filter((score) => score.attackOutcomeId !== harvestOutcomeId()).every((score) => score.score === null)).toBe(true);
    });
  });

  describe('what the label and the certificate labels leave alone', () => {
    it('changes nothing for quantum-vulnerable certificate labels', async () => {
      await ingest([{ type: 'intrusion-set', id: GROUP, name: 'Quiet Listeners', confidence: 90, labels: ['quantum-vulnerable'] }], counterWithEspionageAt(0.1));

      expect(await harvestRowOf(GROUP)).toMatchObject({ probability: COUNTER_HARVEST, judged: false, judgedByLabel: false });
      expect((await analysisOf(GROUP)).harvestLabelled).toBe(false);
      expect(await admittedStixIds()).toEqual([]);
    });

    it('leaves every other outcome stored and admitted as it was', async () => {
      await ingest(sniffingGroup());
      const before = (await rowsOf(GROUP)).filter((row) => row.attackOutcomeId !== harvestOutcomeId());
      const admittedBefore = await Promise.all(OUTCOME_COUNTER_OUTCOMES.map((outcomeId) => admittedStixIds(deriveSeedId(tenantId, outcomeId))));

      await ingest(sniffingGroup({ labels: [HARVEST_LABEL] }));

      const after = (await rowsOf(GROUP)).filter((row) => row.attackOutcomeId !== harvestOutcomeId());
      expect(after.toSorted((a, b) => a.attackOutcomeId.localeCompare(b.attackOutcomeId)))
        .toEqual(before.toSorted((a, b) => a.attackOutcomeId.localeCompare(b.attackOutcomeId)));
      expect(await Promise.all(OUTCOME_COUNTER_OUTCOMES.map((outcomeId) => admittedStixIds(deriveSeedId(tenantId, outcomeId))))).toEqual(admittedBefore);
      expect(await harvestRowOf(GROUP)).toMatchObject({ judgedByLabel: true });
    });
  });
});
