import { describe, expect, it } from 'vitest';
import type { TechniqueReadings } from './technique-verdict';
import { hiddenTechniqueVerdicts, listedTechniqueIds, techniquePertinence, techniqueVerdict, withCarriedParents } from './technique-verdict';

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

describe('listedTechniqueIds', () => {
  const none = { carriedIds: [], findingTechniqueIds: [], testedIds: [], matrixIds: new Set<string>() };

  it('should list a technique the category carries, or a finding opens or scores', () => {
    expect(listedTechniqueIds({ ...none, carriedIds: ['t1190'], findingTechniqueIds: ['t1078'] })).toEqual(new Set(['t1190', 't1078']));
  });

  it('should list a tested technique only while the matrix names it', () => {
    expect(listedTechniqueIds({ ...none, testedIds: ['t1190', 'revoked'], matrixIds: new Set(['t1190']) })).toEqual(new Set(['t1190']));
  });
});

describe('hiddenTechniqueVerdicts', () => {
  const context = (overrides: Partial<Parameters<typeof hiddenTechniqueVerdicts>[1]> = {}): Parameters<typeof hiddenTechniqueVerdicts>[1] => ({
    categoryId: 'host',
    carriedIds: new Set<string>(),
    listedIds: new Set<string>(),
    testsOf: () => NEVER_TESTED,
    misconfiguredIds: new Set<string>(),
    ...overrides,
  });
  const listed = new Set(['t1190']);
  const scored = { scoredIds: ['t1190'], misconfiguredIds: new Set<string>() };
  const openedByHidden = { scoredIds: [], misconfiguredIds: listed };

  it('should read a hidden cell as a scored technique, and list no row for it the tab does not list', () => {
    expect(hiddenTechniqueVerdicts(scored, context())).toEqual([{ verdict: 'open_untested', shownAs: null }]);
    expect(hiddenTechniqueVerdicts(scored, context({ testsOf: () => ({ prevention: null, detection: HELD }) })))
      .toEqual([{ verdict: 'held', shownAs: null }]);
  });

  it('should give the row the category lists the verdict it reads without the cell', () => {
    expect(hiddenTechniqueVerdicts(scored, context({ carriedIds: listed, listedIds: listed })))
      .toEqual([{ verdict: 'open_untested', shownAs: 'not_assessed' }]);
  });

  it('should read the tests on both sides', () => {
    const tested = context({ carriedIds: listed, listedIds: listed, testsOf: () => ({ prevention: FAILED, detection: null }) });
    expect(hiddenTechniqueVerdicts(scored, tested)).toEqual([{ verdict: 'exposed', shownAs: 'not_held' }]);
  });

  it('should read a row listed by a finding or a test alone, the category not carrying it, as out of category', () => {
    expect(hiddenTechniqueVerdicts(scored, context({ listedIds: listed })))
      .toEqual([{ verdict: 'open_untested', shownAs: 'out_of_category' }]);
    expect(hiddenTechniqueVerdicts(scored, context({ listedIds: listed, testsOf: () => ({ prevention: null, detection: HELD }) })))
      .toEqual([{ verdict: 'held', shownAs: 'out_of_category' }]);
  });

  it('should read a misconfiguration opening the technique on both sides, as a visible row does', () => {
    expect(hiddenTechniqueVerdicts(scored, context({ listedIds: listed, misconfiguredIds: listed })))
      .toEqual([{ verdict: 'open_untested', shownAs: 'open_untested' }]);
    expect(hiddenTechniqueVerdicts(scored, context({ listedIds: listed, misconfiguredIds: listed, testsOf: () => ({ prevention: FAILED, detection: null }) })))
      .toEqual([{ verdict: 'exposed', shownAs: 'exposed' }]);
  });

  it('should read a technique only a hidden misconfiguration opens as opened, its row reading what the reader sees', () => {
    expect(hiddenTechniqueVerdicts(openedByHidden, context())).toEqual([{ verdict: 'open_untested', shownAs: null }]);
    expect(hiddenTechniqueVerdicts(openedByHidden, context({ carriedIds: listed, listedIds: listed, testsOf: () => ({ prevention: FAILED, detection: null }) })))
      .toEqual([{ verdict: 'exposed', shownAs: 'not_held' }]);
  });

  it('should add no hidden verdict for a technique a misconfiguration the reader sees already opens, nor twice for a hidden cell', () => {
    expect(hiddenTechniqueVerdicts(openedByHidden, context({ listedIds: listed, misconfiguredIds: listed }))).toEqual([]);
    expect(hiddenTechniqueVerdicts({ scoredIds: ['t1190'], misconfiguredIds: listed }, context())).toHaveLength(1);
  });

  it('should read every row of an unclassified asset as carried', () => {
    expect(hiddenTechniqueVerdicts(scored, context({ categoryId: 'generic_asset', listedIds: listed })))
      .toEqual([{ verdict: 'open_untested', shownAs: 'not_assessed' }]);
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

  it('should name a failed expectation as the door only when no misconfiguration opens the technique too', () => {
    expect(techniquePertinence('host', carried, 't1595', { vulnerable: false, misconfigured: true, failedExpectationOnly: true })).toBe('failed_expectation');
    expect(techniquePertinence('host', carried, 't1595', { vulnerable: false, misconfigured: true, failedExpectationOnly: false })).toBe('misconfiguration');
    expect(techniquePertinence('host', carried, 't1595', { vulnerable: true, misconfigured: true, failedExpectationOnly: true })).toBe('vulnerability');
    expect(techniquePertinence('host', carried, 't1210', { vulnerable: false, misconfigured: true, failedExpectationOnly: true })).toBe('category');
  });

  it('should carry every technique on an unclassified asset, whose category lists none', () => {
    expect(techniquePertinence('generic_asset', new Set(), 't1595', closed)).toBe('category');
  });
});
