import { describe, expect, it } from 'vitest';
import type { CriterionLevels, DerivedLevelsRow } from './derived-criticality';
import { derivedLevelsOfLink, NO_DERIVED_LEVELS, passedLevel, summarizeDerivedCriticality } from './derived-criticality';

const needs = (levels: Partial<CriterionLevels>): CriterionLevels => ({ ...NO_DERIVED_LEVELS, ...levels });

describe('passedLevel', () => {
  it('should pass the level as it is in full', () => {
    expect(passedLevel('very_high', 'full')).toBe('very_high');
    expect(passedLevel('low', 'full')).toBe('low');
  });

  it('should pass one level less when lower, a low need giving nothing', () => {
    expect(passedLevel('very_high', 'lower')).toBe('high');
    expect(passedLevel('medium', 'lower')).toBe('low');
    expect(passedLevel('low', 'lower')).toBeNull();
  });

  it('should pass nothing for none or an empty need', () => {
    expect(passedLevel('very_high', 'none')).toBeNull();
    expect(passedLevel(null, 'full')).toBeNull();
  });
});

describe('derivedLevelsOfLink', () => {
  it('should read the payroll example of the stores role', () => {
    expect(derivedLevelsOfLink(needs({ confidentiality: 'very_high', availability: 'high', traceability: 'high' }), ['stores'])).toEqual({
      availability: 'high', integrity: null, confidentiality: 'very_high', traceability: 'medium',
    });
  });

  it('should combine several roles by the strongest per criterion', () => {
    expect(derivedLevelsOfLink(needs({ confidentiality: 'high', traceability: 'high', availability: 'high' }), ['monitors', 'supports_availability'])).toEqual({
      availability: 'high', integrity: null, confidentiality: 'medium', traceability: 'high',
    });
  });
});

describe('summarizeDerivedCriticality', () => {
  const row = (primaryAssetName: string, roles: DerivedLevelsRow['roles'], levels: Partial<CriterionLevels>): DerivedLevelsRow => ({
    primaryAssetId: `id-${primaryAssetName}`, primaryAssetName, roles, levels: needs(levels),
  });

  it('should have no level without any row', () => {
    expect(summarizeDerivedCriticality([])).toEqual({ level: null, criterion: null, criteria: [] });
  });

  it('should keep the highest of two links per criterion, with every primary asset passing it', () => {
    const summary = summarizeDerivedCriticality([
      row('Payroll', ['stores'], { confidentiality: 'very_high', availability: 'medium' }),
      row('Billing', ['processes'], { confidentiality: 'high', availability: 'high' }),
      row('Accounting', ['stores'], { availability: 'high' }),
    ]);

    expect(summary.level).toBe('very_high');
    expect(summary.criterion).toBe('confidentiality');
    expect(summary.criteria).toEqual([
      {
        criterion: 'availability',
        level: 'high',
        origins: [
          { primaryAssetId: 'id-Accounting', primaryAssetName: 'Accounting', roles: ['stores'] },
          { primaryAssetId: 'id-Billing', primaryAssetName: 'Billing', roles: ['processes'] },
        ],
      },
      { criterion: 'confidentiality', level: 'very_high', origins: [{ primaryAssetId: 'id-Payroll', primaryAssetName: 'Payroll', roles: ['stores'] }] },
    ]);
  });

  it('should name only the roles of a link that pass the level', () => {
    const summary = summarizeDerivedCriticality([row('Payroll', ['reads', 'monitors'], { confidentiality: 'high' })]);

    expect(summary.criteria[0].origins[0].roles).toEqual(['reads']);
  });

  it('should take the first criterion on a tie', () => {
    expect(summarizeDerivedCriticality([row('Payroll', ['stores'], { integrity: 'high', confidentiality: 'high' })]).criterion).toBe('integrity');
  });

  it('should have no level when a lower role meets a low need', () => {
    expect(summarizeDerivedCriticality([row('Payroll', ['monitors'], derivedLevelsOfLink(needs({ confidentiality: 'low' }), ['monitors']))]))
      .toEqual({ level: null, criterion: null, criteria: [] });
  });
});
