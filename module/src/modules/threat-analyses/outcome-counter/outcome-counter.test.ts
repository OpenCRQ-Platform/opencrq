import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { OutcomeCounterRecord } from './outcome-counter';
import { AttackOutcome_HarvestNowDecryptLater } from '../../attack-outcomes/data/attack-outcomes-ids';
import expectedJson from './__fixtures__/parity-expected.json';
import recordsJson from './__fixtures__/parity-records.json';
import {
  hasMinimumEvidence,
  loadOutcomeCounter,
  OUTCOME_COUNTER_OUTCOMES,
  OUTCOME_COUNTER_VERSION,
} from './outcome-counter';
import { OUTCOME_COUNTER_MODEL_DIR } from './model-files';

interface ParityExpectation {
  name: string,
  probabilities: Array<number>,
  hasMinimumEvidence: boolean,
}

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the JSON fixtures are typed by their literal shape, not by the record contract
const records = recordsJson as unknown as Array<OutcomeCounterRecord>;
const expected: Array<ParityExpectation> = expectedJson;

const emptyRecord: OutcomeCounterRecord = {
  id: null,
  type: 'intrusion-set',
  name: 'Example',
  aliases: [],
  title: null,
  description: '',
  motivations: [],
  goals: [],
  malware: [],
  labels: [],
  sectors: [],
  techniques: [],
  parentCount: 0,
  parents: [],
  reports: [],
};

describe('outcome counter parity with the expected scores', () => {
  const counter = loadOutcomeCounter();

  it('exposes its version and the eight outcomes', () => {
    expect(counter.version).toBe(OUTCOME_COUNTER_VERSION);
    expect(OUTCOME_COUNTER_OUTCOMES).toHaveLength(8);
    expect(new Set(OUTCOME_COUNTER_OUTCOMES).size).toBe(8);
    expect(OUTCOME_COUNTER_OUTCOMES).toContain(AttackOutcome_HarvestNowDecryptLater);
  });

  it('has one expectation per record', () => {
    expect(expected).toHaveLength(records.length);
  });

  records.forEach((record, index) => {
    const reference = expected[index];

    it(`predicts ${reference.name} within 1e-12 of the reference`, () => {
      const probabilities = counter.predict(record);
      expect(probabilities).toHaveLength(OUTCOME_COUNTER_OUTCOMES.length);
      probabilities.forEach((value, outcome) => {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
        expect(Math.abs(value - reference.probabilities[outcome])).toBeLessThanOrEqual(1e-12);
      });
    });

    it(`reports the reference minimum evidence flag for ${reference.name}`, () => {
      expect(hasMinimumEvidence(record)).toBe(reference.hasMinimumEvidence);
    });
  });
});

describe('the harvest now, decrypt later outcome', () => {
  const counter = loadOutcomeCounter();
  const harvest = OUTCOME_COUNTER_OUTCOMES.indexOf(AttackOutcome_HarvestNowDecryptLater);
  const group = { ...emptyRecord, description: 'A state-sponsored group targeting telecommunications providers.' };

  it('weighs an actor documented collecting traffic in bulk far above one that is not', () => {
    const collecting = counter.predict({ ...group, techniques: ['T1040', 'T1557.002', 'T1602.002'] })[harvest];
    const encrypting = counter.predict({ ...group, techniques: ['T1486', 'T1490'] })[harvest];
    expect(collecting).toBeGreaterThan(0.5);
    expect(encrypting).toBeLessThan(0.1);
  });

  it('records its positive signal and its measured calibration with the model', () => {
    const measured = z.object({ positives: z.number(), brier: z.number(), ece: z.number() });
    const notes = z.object({ notes: z.object({ 'Harvest Now, Decrypt Later': z.object({ positiveSignal: z.string(), measured }) }) })
      .parse(JSON.parse(fs.readFileSync(path.join(OUTCOME_COUNTER_MODEL_DIR, 'calibration.json'), 'utf8')))
      .notes['Harvest Now, Decrypt Later'];
    for (const technique of ['T1040', 'T1557', 'T1020.001', 'T1602', 'T1599']) {
      expect(notes.positiveSignal).toContain(technique);
    }
    expect(notes.measured.positives).toBeGreaterThan(0);
    expect(notes.measured.brier).toBeLessThan(0.05);
    expect(notes.measured.ece).toBeLessThan(0.05);
  });
});

describe('hasMinimumEvidence', () => {
  it('is true with a description', () => {
    expect(hasMinimumEvidence({ ...emptyRecord, description: 'Targets banks.' })).toBe(true);
  });

  it('is false with a blank description', () => {
    expect(hasMinimumEvidence({ ...emptyRecord, description: '   ' })).toBe(false);
  });

  it('needs a report summary longer than 100 characters', () => {
    const report = (length: number) => ({ title: 'Report', summary: 'x'.repeat(length), labels: [] });
    expect(hasMinimumEvidence({ ...emptyRecord, reports: [report(101)] })).toBe(true);
    expect(hasMinimumEvidence({ ...emptyRecord, reports: [report(100)] })).toBe(false);
  });

  it('is true with a motivation or a goal', () => {
    expect(hasMinimumEvidence({ ...emptyRecord, motivations: ['financial-gain'] })).toBe(true);
    expect(hasMinimumEvidence({ ...emptyRecord, goals: ['steal data'] })).toBe(true);
  });

  it('is true with a parent that has probabilities and false with one that has none', () => {
    const known = { inferred: false, probabilities: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], evidenceSufficient: true };
    expect(hasMinimumEvidence({ ...emptyRecord, parents: [known] })).toBe(true);
    expect(hasMinimumEvidence({ ...emptyRecord, parents: [{ ...known, probabilities: null }] })).toBe(false);
  });

  it('counts an evidenced parent only on a threat with at most 3 parents', () => {
    const known = { inferred: false, probabilities: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], evidenceSufficient: true };
    expect(hasMinimumEvidence({ ...emptyRecord, parentCount: 3, parents: [known] })).toBe(true);
    expect(hasMinimumEvidence({ ...emptyRecord, parentCount: 4, parents: [known] })).toBe(false);
  });

  it('is false with a parent whose probabilities lack minimum evidence of their own', () => {
    const prior = { inferred: false, probabilities: [0.1, 0.1, 0.1, 0.1, 0.6, 0.1, 0.1], evidenceSufficient: false };
    expect(hasMinimumEvidence({ ...emptyRecord, parents: [prior] })).toBe(false);
  });

  it('is false with only techniques and malware', () => {
    expect(hasMinimumEvidence({
      ...emptyRecord,
      techniques: ['T1566', 'T1059'],
      malware: [{ name: 'Example Loader', types: ['loader'] }],
    })).toBe(false);
  });
});

describe('loadOutcomeCounter', () => {
  it('returns the same counter on every call', () => {
    expect(loadOutcomeCounter()).toBe(loadOutcomeCounter());
  });

  it('refuses a calibration that weighs a fine-tuned model', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outcome-counter-'));
    try {
      fs.writeFileSync(path.join(dir, 'logistic.json'), JSON.stringify({}));
      fs.writeFileSync(path.join(dir, 'calibration.json'), JSON.stringify({
        logistic: [],
        finetuned: [[1, 0]],
        weights: { logistic: 1, finetuned: 1 },
      }));
      expect(() => loadOutcomeCounter(dir)).toThrow(/fine-tuned/i);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a model whose parent outcomes are not the ones a parent carries', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outcome-counter-'));
    try {
      const logistic = z.object({ outcomes: z.array(z.string()) })
        .parse(JSON.parse(fs.readFileSync(path.join(OUTCOME_COUNTER_MODEL_DIR, 'logistic.json'), 'utf8')));
      fs.writeFileSync(path.join(dir, 'logistic.json'), JSON.stringify({ outcomes: logistic.outcomes, parentOutcomes: logistic.outcomes }));
      fs.writeFileSync(path.join(dir, 'calibration.json'), JSON.stringify({ logistic: [], finetuned: null, weights: { logistic: 1, finetuned: 0 } }));
      expect(() => loadOutcomeCounter(dir)).toThrow(/parent outcomes/i);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
