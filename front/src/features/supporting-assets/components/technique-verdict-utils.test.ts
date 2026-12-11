import { describe, expect, it } from 'vitest';
import type { TechniqueReadings } from './technique-verdict-utils';
import { countVerdicts, techniquePertinence, techniqueVerdict, testStatus, VERDICT_ORDER, withCarriedParents } from './technique-verdict-utils';

const NEVER_TESTED = { prevention: null, detection: null };
const FAILED = { held: 0, total: 8 };
const PARTIAL = { held: 1, total: 8 };
const HELD = { held: 8, total: 8 };

const reading = (overrides: Partial<TechniqueReadings>): TechniqueReadings => ({
  inCategory: true,
  vulnerable: false,
  misconfigured: false,
  ...NEVER_TESTED,
  ...overrides,
});

describe('techniqueVerdict', () => {
  it('should read a technique the category does not carry as out of category, whatever its results', () => {
    expect(techniqueVerdict(reading({ inCategory: false, vulnerable: true, prevention: FAILED, detection: FAILED }))).toBe('out_of_category');
    expect(techniqueVerdict(reading({ inCategory: false, prevention: HELD }))).toBe('out_of_category');
  });

  it('should read a technique as held once every prevention or every detection test held', () => {
    expect(techniqueVerdict(reading({ vulnerable: true, prevention: FAILED, detection: HELD }))).toBe('held');
    expect(techniqueVerdict(reading({ prevention: HELD, detection: null }))).toBe('held');
  });

  it('should read a technique a vulnerability opens, tested and held by neither, as exposed', () => {
    expect(techniqueVerdict(reading({ vulnerable: true, prevention: FAILED, detection: PARTIAL }))).toBe('exposed');
    expect(techniqueVerdict(reading({ vulnerable: true, prevention: null, detection: FAILED }))).toBe('exposed');
  });

  it('should read a technique a vulnerability opens and nothing tested here as open, untested', () => {
    expect(techniqueVerdict(reading({ vulnerable: true }))).toBe('open_untested');
  });

  it('should weigh a misconfiguration opening the technique as a vulnerability does', () => {
    expect(techniqueVerdict(reading({ misconfigured: true, prevention: FAILED }))).toBe('exposed');
    expect(techniqueVerdict(reading({ misconfigured: true }))).toBe('open_untested');
    expect(techniqueVerdict(reading({ misconfigured: true, detection: HELD }))).toBe('held');
  });

  it('should read a technique tested and held by neither, with no vulnerability, as not held', () => {
    expect(techniqueVerdict(reading({ prevention: PARTIAL, detection: FAILED }))).toBe('not_held');
  });

  it('should read a technique with none of the above as not assessed', () => {
    expect(techniqueVerdict(reading({}))).toBe('not_assessed');
  });

  it('should never read an empty tally as held', () => {
    expect(techniqueVerdict(reading({ prevention: { held: 0, total: 0 } }))).toBe('not_held');
  });
});

describe('countVerdicts', () => {
  it('should count every verdict, zero for those absent', () => {
    expect(countVerdicts(['exposed', 'exposed', 'out_of_category'])).toEqual({
      exposed: 2, open_untested: 0, not_held: 0, held: 0, not_assessed: 0, out_of_category: 1,
    });
  });

  it('should rank exposed first and out of category last', () => {
    expect(VERDICT_ORDER[0]).toBe('exposed');
    expect(VERDICT_ORDER.at(-1)).toBe('out_of_category');
  });
});

describe('techniquePertinence', () => {
  const carried = new Set(['t1210']);
  const closed = { vulnerable: false, misconfigured: false };

  it('should carry a technique the category lists, and no other', () => {
    expect(techniquePertinence('host', carried, 't1210', closed)).toBe('category');
    expect(techniquePertinence('host', carried, 't1595', closed)).toBeNull();
  });

  it('should name the category before any door, when it carries the technique', () => {
    expect(techniquePertinence('host', carried, 't1210', { vulnerable: true, misconfigured: true })).toBe('category');
  });

  it('should make a technique a vulnerability or a misconfiguration opens relevant on the asset, outside its category', () => {
    expect(techniquePertinence('host', carried, 't1595', { vulnerable: true, misconfigured: true })).toBe('vulnerability');
    expect(techniquePertinence('host', carried, 't1595', { vulnerable: false, misconfigured: true })).toBe('misconfiguration');
  });

  it('should carry every technique on an unclassified asset, whose category lists none', () => {
    expect(techniquePertinence('generic_asset', new Set(), 't1595', closed)).toBe('category');
  });
});

describe('withCarriedParents', () => {
  const techniques = [
    { id: 't1020', parentTechniqueId: null },
    { id: 't1020.001', parentTechniqueId: 't1020' },
    { id: 't1595.002', parentTechniqueId: 't1595' },
  ];

  it('should carry the parent of a carried sub-technique', () => {
    expect([...withCarriedParents(new Set(['t1020.001']), techniques)].sort()).toEqual(['t1020', 't1020.001']);
  });

  it('should carry no sub-technique of a carried parent, nor the parent of an uncarried one', () => {
    expect([...withCarriedParents(new Set(['t1020']), techniques)]).toEqual(['t1020']);
  });
});

describe('testStatus', () => {
  it('should tell a tally held in full, in part and not at all', () => {
    expect(testStatus(HELD)).toBe('held');
    expect(testStatus(PARTIAL)).toBe('partial');
    expect(testStatus(FAILED)).toBe('not_held');
  });
});
