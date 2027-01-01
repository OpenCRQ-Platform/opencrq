import { describe, expect, it } from 'vitest';
import type { SyncRule } from './rule-set';
import { SYNC_FINDING_TYPES } from './constants';
import { sameRule, syncRuleSet, withDefaultRules } from './rule-set';
import { syncRulesInputSchema } from './validation';

const CHANGED_AT = new Date('2026-12-01T00:00:00Z');
const rule = (overrides: Partial<SyncRule> = {}): SyncRule => ({ findingType: 'cve', enabled: true, scanners: null, changedAt: CHANGED_AT, ...overrides });

describe('withDefaultRules', () => {
  it('synchronizes every type whole while nothing is stored', () => {
    const rules = withDefaultRules('openaev', []);

    expect(rules.map(({ findingType }) => findingType)).toEqual([...SYNC_FINDING_TYPES]);
    for (const findingType of SYNC_FINDING_TYPES) {
      expect(syncRuleSet(rules).admits(findingType, { scanner: null })).toBe(true);
      expect(syncRuleSet(rules).admits(findingType, { scanner: 'nmap' })).toBe(true);
    }
    expect(syncRuleSet(rules).readRequiredSince(SYNC_FINDING_TYPES)).toBeNull();
  });

  it('keeps a stored rule and gives the other types their default', () => {
    const rules = withDefaultRules('openaev', [rule({ enabled: false })]);

    expect(rules.filter(({ enabled }) => !enabled).map(({ findingType }) => findingType)).toEqual(['cve']);
  });
});

describe('syncRuleSet', () => {
  it('admits nothing of a type switched off, its scanners notwithstanding', () => {
    expect(syncRuleSet([rule({ enabled: false, scanners: ['nmap'] })]).admits('cve', { scanner: 'nmap' })).toBe(false);
  });

  it('admits the chosen scanners alone, and no finding whose scanner is unknown', () => {
    const rules = syncRuleSet([rule({ scanners: ['nmap'] })]);

    expect(rules.admits('cve', { scanner: 'nmap' })).toBe(true);
    expect(rules.admits('cve', { scanner: 'nuclei' })).toBe(false);
    expect(rules.admits('cve', { scanner: null })).toBe(false);
    expect(rules.admits('weakness', { scanner: 'nuclei' })).toBe(true);
  });

  it('asks for a read since the latest change of the enabled types it is asked about', () => {
    const later = new Date('2026-12-02T00:00:00Z');
    const rules = syncRuleSet([rule(), rule({ findingType: 'weakness', changedAt: later }), rule({ findingType: 'security_result', enabled: false })]);

    expect(rules.readRequiredSince(['cve'])).toEqual(CHANGED_AT);
    expect(rules.readRequiredSince(['cve', 'weakness'])).toEqual(later);
    expect(rules.readRequiredSince(['security_result'])).toBeNull();
  });
});

describe('sameRule', () => {
  it('compares scanners as a set, and no condition with no condition', () => {
    expect(sameRule({ enabled: true, scanners: ['a', 'b'] }, { enabled: true, scanners: ['b', 'a'] })).toBe(true);
    expect(sameRule({ enabled: true, scanners: null }, { enabled: true, scanners: null })).toBe(true);
    expect(sameRule({ enabled: true, scanners: null }, { enabled: true, scanners: ['a'] })).toBe(false);
    expect(sameRule({ enabled: true, scanners: null }, { enabled: false, scanners: null })).toBe(false);
  });
});

describe('syncRulesInputSchema', () => {
  const input = { findingType: 'cve', enabled: true, scanners: null };

  it('refuses a type given twice, an empty list of scanners and a type that is not offered', () => {
    expect(syncRulesInputSchema.safeParse([input]).success).toBe(true);
    expect(syncRulesInputSchema.safeParse([input, input]).success).toBe(false);
    expect(syncRulesInputSchema.safeParse([{ ...input, scanners: [] }]).success).toBe(false);
    expect(syncRulesInputSchema.safeParse([{ ...input, findingType: 'credentials' }]).success).toBe(false);
  });
});
