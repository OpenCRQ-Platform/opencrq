import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { EntryControlRow, EntryTechniqueRow } from './ransomware-engine-utils';
import { chainSteps, entryLineTechniqueIds, entryProtection, entryTechniqueRows, formatAttemptsPerYear, formatEntryPart, isRansomwareEngineRun } from './ransomware-engine-utils';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const row = (overrides: Partial<EntryTechniqueRow> = {}): EntryTechniqueRow => ({
  id: 'row',
  techniqueExternalId: 'T1190',
  name: null,
  attemptsMean: 10,
  enterMean: 0.5,
  rightsPassMean: 0.8,
  reachPassMean: 0.5,
  encryptPassMean: 0.5,
  containmentMean: 0.1,
  aleMean: 100,
  successfulEntryShare: 0.5,
  ...overrides,
});

describe('isRansomwareEngineRun', () => {
  it('is true for a run of the ransomware engine', () => {
    expect(isRansomwareEngineRun({ engine: 'ransomware-v4' })).toBe(true);
  });

  it('is false for an attack run, no run and an unknown engine', () => {
    expect(isRansomwareEngineRun({ engine: 'attack-run' })).toBe(false);
    expect(isRansomwareEngineRun(null)).toBe(false);
    expect(isRansomwareEngineRun(undefined)).toBe(false);
  });
});

describe('entryTechniqueRows', () => {
  it('returns nothing for no row', () => {
    expect(entryTechniqueRows([])).toEqual([]);
  });

  it('sorts by loss, largest first, and the loss shares sum to one', () => {
    const rows = entryTechniqueRows([
      row({ id: 'a', aleMean: 100 }),
      row({ id: 'b', aleMean: 300 }),
      row({ id: 'c', aleMean: 100 }),
    ]);

    expect(rows.map((r) => r.id)).toEqual(['b', 'a', 'c']);
    expect(rows[0].aleShare).toBeCloseTo(0.6);
    expect(rows.reduce((sum, r) => sum + (r.aleShare ?? 0), 0)).toBeCloseTo(1);
  });

  it('has no loss share when the run priced no loss, and sorts unpriced rows last', () => {
    const rows = entryTechniqueRows([row({ id: 'a', aleMean: null }), row({ id: 'b', aleMean: 0 }), row({ id: 'c', aleMean: 5 })]);

    expect(rows.map((r) => r.id)).toEqual(['c', 'b', 'a']);
    expect(rows[2].aleShare).toBeNull();
    expect(entryTechniqueRows([row({ aleMean: 0 })])[0].aleShare).toBeNull();
  });

  it('reads the chance to reach encryption as the entered, uncontained chain', () => {
    // 0.5 enter x 0.8 x 0.5 x 0.5 x (1 - 0.1 / 0.5)
    expect(entryTechniqueRows([row()])[0].encryptChance).toBeCloseTo(0.5 * 0.8 * 0.5 * 0.5 * 0.8);
  });

  it('reads a technique that never enters as a zero chance', () => {
    expect(entryTechniqueRows([row({ enterMean: 0, containmentMean: 0 })])[0].encryptChance).toBe(0);
  });
});

describe('chainSteps', () => {
  it('lists the five steps in order with their pass', () => {
    const steps = chainSteps(row());

    expect(steps.map((step) => step.key)).toEqual(['enter', 'rights', 'reach', 'encrypt', 'notContained']);
    expect(steps.map((step) => step.pass)).toEqual([0.5, 0.8, 0.5, 0.5, 0.8].map((p) => expect.closeTo(p)));
  });

  it('reads the not-contained step as zero when nothing entered', () => {
    expect(chainSteps(row({ enterMean: 0, containmentMean: 0 }))[4].pass).toBe(0);
  });
});

describe('entryLineTechniqueIds', () => {
  it('splits a grouped line into its techniques', () => {
    expect(entryLineTechniqueIds('T1190+T1133')).toEqual(['T1190', 'T1133']);
    expect(entryLineTechniqueIds('T1078')).toEqual(['T1078']);
  });
});

describe('formatAttemptsPerYear', () => {
  it('keeps two significant digits below ten, so a small value never reads zero', () => {
    expect(formatAttemptsPerYear(0.0451)).toBe('0.045');
    expect(formatAttemptsPerYear(0.04)).toBe('0.04');
    expect(formatAttemptsPerYear(1.84)).toBe('1.8');
    expect(formatAttemptsPerYear(9.96)).toBe('10');
  });

  it('writes whole numbers from ten up, without rounding to the tens', () => {
    expect(formatAttemptsPerYear(10)).toBe('10');
    expect(formatAttemptsPerYear(123.4)).toBe('123');
  });
});

const control = (overrides: Partial<EntryControlRow> = {}): EntryControlRow => ({
  id: 'control',
  techniqueExternalId: 'T1078',
  controlExternalId: 'IDP',
  share: 0.2,
  before: 0.8,
  after: 0.4,
  sourceKey: null,
  kind: null,
  sources: [],
  ...overrides,
});

const protectedControls = (protection: ReturnType<typeof entryProtection>) =>
  (protection.kind === 'protected' ? protection.controls : []);

describe('entryProtection', () => {
  it('sorts the controls of the line by share, largest first, and carries the entry chances', () => {
    const protection = entryProtection([
      control({ controlExternalId: 'SAT', share: 0.1 }),
      control({ controlExternalId: 'IDP', share: 0.3 }),
      control({ techniqueExternalId: 'T1566', controlExternalId: 'WAF', share: 0.4, before: 0.9, after: 0.5 }),
    ], 'T1078', 0.4);

    expect(protection).toMatchObject({ kind: 'protected', before: 0.8, after: 0.4 });
    expect(protection.kind === 'protected' && protection.controls.map((c) => c.controlExternalId)).toEqual(['IDP', 'SAT']);
  });

  it('leaves out a control whose share is zero or negative', () => {
    const protection = entryProtection([
      control({ controlExternalId: 'IDP', share: 0.4 }),
      control({ controlExternalId: 'SAT', share: 0 }),
      control({ controlExternalId: 'PAM', share: -0.05 }),
    ], 'T1078', 0.4);

    expect(protectedControls(protection).map((c) => c.controlExternalId)).toEqual(['IDP']);
  });

  it('gives each control its part of the drop, the parts of a line summing to one', () => {
    const protection = entryProtection([
      control({ controlExternalId: 'IDP', share: 0.3 }),
      control({ controlExternalId: 'SAT', share: 0.1 }),
    ], 'T1078', 0.4);

    expect(protectedControls(protection)[0]?.part).toBeCloseTo(0.75);
    expect(protectedControls(protection)[1]?.part).toBeCloseTo(0.25);
    expect(protectedControls(protection).reduce((sum, c) => sum + c.part, 0)).toBeCloseTo(1);
  });

  it('is uncovered for an exposed line with no row, no drop, or no control left', () => {
    const uncovered = { kind: 'uncovered' };
    expect(entryProtection([], 'T1189', 0.3)).toEqual(uncovered);
    expect(entryProtection([control({ techniqueExternalId: 'T1566' })], 'T1189', 0.3)).toEqual(uncovered);
    expect(entryProtection([control({ before: 0.5, after: 0.5, share: 0 })], 'T1078', 0.5)).toEqual(uncovered);
    expect(entryProtection([control({ before: 0.4, after: 0.6, share: 0.1 })], 'T1078', 0.6)).toEqual(uncovered);
    expect(entryProtection([control({ share: 0 })], 'T1078', 0.4)).toEqual(uncovered);
  });

  it('is unexposed when the chance to enter with no entry control is zero, with rows or without', () => {
    const unexposed = { kind: 'unexposed' };
    expect(entryProtection([control({ before: 0, after: 0, share: 0 })], 'T1078', 0)).toEqual(unexposed);
    expect(entryProtection([], 'T1133', 0)).toEqual(unexposed);
    expect(entryProtection([control({ techniqueExternalId: 'T1566' })], 'T1133', 0)).toEqual(unexposed);
  });

  it('reads a sourced cell with sources as sourced, and every other case as an estimate', () => {
    const sources = [{ authors: 'CISA', title: 'Guide', year: 2022, url: null }];
    const provenance = (overrides: Partial<EntryControlRow>) =>
      protectedControls(entryProtection([control(overrides)], 'T1078', 0.4))[0]?.provenance;

    expect(provenance({ kind: 'sourced', sourceKey: 'IDP/T1078/L2', sources })).toEqual({ kind: 'sourced', sources });
    expect(provenance({ kind: 'sourced', sourceKey: 'IDP/T1078/L2', sources: [] })).toEqual({ kind: 'estimate' });
    expect(provenance({ kind: 'judgment', sourceKey: 'IDP/T1078/L2', sources })).toEqual({ kind: 'estimate' });
    expect(provenance({ kind: null, sources: [] })).toEqual({ kind: 'estimate' });
  });
});

describe('formatEntryPart', () => {
  it('reads a part under one percent as an inequality, never as zero', () => {
    expect(formatEntryPart(0.003)).toBe('<1%');
    expect(formatEntryPart(0.0049)).toBe('<1%');
  });

  it('rounds a part from one percent up to a whole percent', () => {
    expect(formatEntryPart(0.005)).toBe('1%');
    expect(formatEntryPart(0.754)).toBe('75%');
    expect(formatEntryPart(1)).toBe('100%');
  });

  it('reads an absent part as zero', () => {
    expect(formatEntryPart(0)).toBe('0%');
  });
});
