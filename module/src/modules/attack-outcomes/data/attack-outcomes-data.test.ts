import { describe, expect, it } from 'vitest';
import { mitreTacticsData, mitreTechniquesData } from '../../mitre-attack/data';
import { TEF_OUTCOME_BY_KEY } from '../../tef-catalog/catalogue-constants';
import { deriveSeedId } from '../../../seed-ids';
import * as outcomeIds from './attack-outcomes-ids';
import { ATTACK_OUTCOMES, harvestTechniquesOf, terminalStepKeyOf } from './attack-outcomes-data';
import { borrowedFrequencyOf, frequencyCatalogOutcomeId } from './attack-outcomes-seed';

// The catalog is closed reference data: every count below is pinned as a literal so that any edit
// to the seed source shows up as a reviewed diff in this file rather than passing silently.
const OUTCOME_COUNT = 8;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isNonEmpty = (value: string) => value.trim().length > 0;

describe('ATTACK_OUTCOMES', () => {
  it('holds the eight attack outcomes, one per declared identifier', () => {
    expect(ATTACK_OUTCOMES).toHaveLength(OUTCOME_COUNT);
    // The ids file is sorted by name and the catalog by narrative order, so the guard is a set
    // comparison: it catches an id declared and never used, and an entry built on an inline UUID.
    expect(ATTACK_OUTCOMES.map((outcome) => outcome.id).toSorted()).toEqual(Object.values(outcomeIds).toSorted());
  });

  it('gives every outcome a positive reference dwell and non-empty labels', () => {
    for (const outcome of ATTACK_OUTCOMES) {
      expect(isNonEmpty(outcome.name)).toBe(true);
      expect(isNonEmpty(outcome.description)).toBe(true);
      expect(outcome.referenceDwellDays).toBeGreaterThan(0);
      expect(Number.isFinite(outcome.referenceDwellDays)).toBe(true);
    }
  });

  // The key set is pinned so that adding an occurrence probability or an occurrence rate field to
  // an outcome fails this test instead of passing review unnoticed.
  it('exposes exactly the expected keys on every outcome entry', () => {
    for (const outcome of ATTACK_OUTCOMES) {
      expect(Object.keys(outcome).filter((key) => key !== 'scenarioProposals' && key !== 'frequencyBorrowedFrom').sort()).toEqual([
        'criteriaReached',
        'description',
        'id',
        'impactTechniqueExternalIds',
        'name',
        'pqc',
        'referenceDwellDays',
        'relatedTechniqueExternalIds',
        'signatureTechniqueExternalIds',
        'terminalStep',
      ]);
    }
  });

  it('ends data outcomes on exfiltration, disruption outcomes on impact and encrypted data exfiltration on its harvest', () => {
    expect(Object.fromEntries(ATTACK_OUTCOMES.map((outcome) => [outcome.name, outcome.terminalStep]))).toEqual({
      'Ransomware': { tacticExternalId: 'TA0040' },
      'Data Theft Extortion': { tacticExternalId: 'TA0010' },
      'Data Breach & Resale': { tacticExternalId: 'TA0010' },
      'Financial Fraud & Funds Theft': { tacticExternalId: 'TA0040' },
      'Espionage': { tacticExternalId: 'TA0010' },
      'Encrypted Data Exfiltration (HNDL)': {
        harvestTechniqueExternalIds: ['T1040', 'T1557', 'T1020.001', 'T1530', 'T1039', 'T1602', 'T1599', 'T1600', 'T1689'],
      },
      'Service Disruption': { tacticExternalId: 'TA0040' },
      'Destructive Attack': { tacticExternalId: 'TA0040' },
    });
  });

  it('stores the terminal tactic, or the harvest step, in the terminal tactic column', () => {
    expect(ATTACK_OUTCOMES.map((outcome) => terminalStepKeyOf(outcome.terminalStep)).toSorted())
      .toEqual(['TA0010', 'TA0010', 'TA0010', 'TA0040', 'TA0040', 'TA0040', 'TA0040', 'harvest']);
  });

  it('plays only vendored, non-revoked techniques at a harvest step', () => {
    const live = new Set(mitreTechniquesData.filter((technique) => !technique.revoked).map((technique) => technique.externalId));
    for (const outcome of ATTACK_OUTCOMES) {
      expect(harvestTechniquesOf(outcome.terminalStep).filter((externalId) => !live.has(externalId)), outcome.name).toEqual([]);
    }
  });

  it('flags only encrypted data exfiltration as post-quantum', () => {
    expect(ATTACK_OUTCOMES.filter((outcome) => outcome.pqc).map((outcome) => outcome.id)).toEqual([outcomeIds.AttackOutcome_HarvestNowDecryptLater]);
  });

  it('lists as impact techniques every non-revoked technique of the terminal tactic, or the harvest list', () => {
    const live = mitreTechniquesData.filter((technique) => !technique.revoked);
    for (const outcome of ATTACK_OUTCOMES) {
      const step = outcome.terminalStep;
      const expected = 'tacticExternalId' in step
        ? live.filter((technique) => technique.tacticIds.includes(mitreTacticsData.find((tactic) => tactic.externalId === step.tacticExternalId)!.id)).map((technique) => technique.externalId)
        : harvestTechniquesOf(step);
      expect(outcome.impactTechniqueExternalIds.toSorted(), outcome.name).toEqual(expected.toSorted());
    }
  });

  it('grades the criteria each outcome reaches, availability, integrity, confidentiality then traceability', () => {
    expect(Object.fromEntries(ATTACK_OUTCOMES.map(({ name, criteriaReached: c }) => [
      name,
      [c.availability, c.integrity, c.confidentiality, c.traceability],
    ]))).toEqual({
      'Ransomware': ['full', 'lower', 'full', 'none'],
      'Data Theft Extortion': ['none', 'none', 'full', 'none'],
      'Data Breach & Resale': ['none', 'none', 'full', 'none'],
      'Financial Fraud & Funds Theft': ['none', 'full', 'none', 'lower'],
      'Espionage': ['none', 'none', 'full', 'none'],
      'Encrypted Data Exfiltration (HNDL)': ['none', 'none', 'full', 'none'],
      'Service Disruption': ['full', 'none', 'none', 'none'],
      'Destructive Attack': ['full', 'full', 'none', 'none'],
    });
  });

  it('writes every identifier as a well-formed UUID', () => {
    for (const outcome of ATTACK_OUTCOMES) {
      expect(outcome.id).toMatch(UUID_PATTERN);
    }
  });
});

describe('ATTACK_OUTCOMES outcome techniques', () => {
  const techniqueByExternalId = new Map(mitreTechniquesData.map((technique) => [technique.externalId, technique]));

  it('resolves every curated identifier in the vendored MITRE dataset, non-revoked', () => {
    // The tenant seeder resolves external ids against this dataset and silently skips unmatched
    // ones, and the repository filters revoked techniques out, so a revoked id costs the
    // association exactly as a typo would.
    const unresolved: Array<string> = [];
    const revoked: Array<string> = [];

    for (const outcome of ATTACK_OUTCOMES) {
      for (const externalId of [...outcome.signatureTechniqueExternalIds, ...outcome.relatedTechniqueExternalIds, ...outcome.impactTechniqueExternalIds]) {
        const technique = techniqueByExternalId.get(externalId);
        if (!technique) {
          unresolved.push(`${outcome.name}:${externalId}`);
        } else if (technique.revoked) {
          revoked.push(`${outcome.name}:${externalId}`);
        }
      }
    }

    expect(unresolved).toEqual([]);
    expect(revoked).toEqual([]);
  });

  it('leaves every outcome with at least one signature technique', () => {
    // An outcome shipping with zero active techniques makes every CRQ run on it throw
    // 'Cannot run CRQ simulation: attack outcome has no active techniques'.
    for (const outcome of ATTACK_OUTCOMES) {
      expect(outcome.signatureTechniqueExternalIds.length).toBeGreaterThan(0);
    }
  });

  it('lets encrypted data exfiltration alone borrow a frequency, the one the catalogue reads for Espionage', () => {
    const borrowing = ATTACK_OUTCOMES.flatMap((outcome) => (outcome.frequencyBorrowedFrom === undefined ? [] : [[outcome.id, outcome.frequencyBorrowedFrom]]));
    expect(borrowing).toEqual([[outcomeIds.AttackOutcome_HarvestNowDecryptLater, { outcomeId: outcomeIds.AttackOutcome_Espionage, reason: 'undetected_harvest' }]]);
    expect(Object.values(TEF_OUTCOME_BY_KEY)).toContain(outcomeIds.AttackOutcome_Espionage);
  });

  it('reads every other outcome frequency on its own catalogue row', () => {
    expect(frequencyCatalogOutcomeId(outcomeIds.AttackOutcome_HarvestNowDecryptLater)).toBe(outcomeIds.AttackOutcome_Espionage);
    for (const outcomeId of Object.values(TEF_OUTCOME_BY_KEY)) {
      expect(frequencyCatalogOutcomeId(outcomeId)).toBe(outcomeId);
    }
  });

  it('names the tenant row of the lending outcome', () => {
    const tenantId = '0190c0de-0000-7000-8000-000000000001';
    expect(borrowedFrequencyOf(tenantId, deriveSeedId(tenantId, outcomeIds.AttackOutcome_HarvestNowDecryptLater))).toEqual({
      catalogOutcomeId: outcomeIds.AttackOutcome_Espionage,
      attackOutcomeId: deriveSeedId(tenantId, outcomeIds.AttackOutcome_Espionage),
      reason: 'undetected_harvest',
    });
    expect(borrowedFrequencyOf(tenantId, deriveSeedId(tenantId, outcomeIds.AttackOutcome_Espionage))).toBeUndefined();
  });

  it('never lists the same identifier twice within one outcome', () => {
    for (const outcome of ATTACK_OUTCOMES) {
      const all = [...outcome.signatureTechniqueExternalIds, ...outcome.relatedTechniqueExternalIds];
      expect(new Set(all).size).toBe(all.length);
    }
  });
});
