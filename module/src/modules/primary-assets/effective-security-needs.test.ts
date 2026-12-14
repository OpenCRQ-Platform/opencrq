import { describe, expect, it } from 'vitest';
import { BUSINESS_VALUE_CATEGORIES } from '../business-value-categories/data/business-value-categories-data';
import { BUSINESS_VALUE_CATEGORY_DEFAULT_NEEDS, REGULATED_BUSINESS_VALUE_CATEGORY_CODE } from '../business-value-categories/data/business-value-categories-default-needs';
import { resolveEffectiveSecurityNeeds } from './effective-security-needs';

const UNRATED = { availability: null, integrity: null, confidentiality: null, traceability: null } as const;

const levels = (needs: ReturnType<typeof resolveEffectiveSecurityNeeds>) => ({
  availability: needs.availability?.level ?? null,
  integrity: needs.integrity?.level ?? null,
  confidentiality: needs.confidentiality?.level ?? null,
  traceability: needs.traceability?.level ?? null,
});

describe('BUSINESS_VALUE_CATEGORY_DEFAULT_NEEDS', () => {
  it('gives a profile to every category of the catalogue but the regulated one', () => {
    const codes = BUSINESS_VALUE_CATEGORIES.map((category) => category.code);
    expect(codes).toContain(REGULATED_BUSINESS_VALUE_CATEGORY_CODE);
    expect(Object.keys(BUSINESS_VALUE_CATEGORY_DEFAULT_NEEDS).toSorted())
      .toEqual(codes.filter((code) => code !== REGULATED_BUSINESS_VALUE_CATEGORY_CODE).toSorted());
  });
});

describe('resolveEffectiveSecurityNeeds', () => {
  it('should default every need of an unrated asset from its single category', () => {
    const needs = resolveEffectiveSecurityNeeds(UNRATED, ['proprietary-information']);

    expect(needs.confidentiality).toEqual({ level: 'very_high', origin: 'defaulted', categoryCodes: ['proprietary-information'] });
    expect(levels(needs)).toEqual({ availability: 'medium', integrity: 'high', confidentiality: 'very_high', traceability: 'medium' });
  });

  it('should take the highest profile criterion by criterion and name every category reaching it', () => {
    const needs = resolveEffectiveSecurityNeeds(UNRATED, ['personal-data', 'payment-card-data']);

    expect(needs.confidentiality).toEqual({ level: 'very_high', origin: 'defaulted', categoryCodes: ['payment-card-data'] });
    expect(needs.traceability).toEqual({ level: 'high', origin: 'defaulted', categoryCodes: ['personal-data', 'payment-card-data'] });
  });

  it('should raise the other categories one level when regulated is ticked with them', () => {
    const needs = resolveEffectiveSecurityNeeds(UNRATED, ['personal-data', REGULATED_BUSINESS_VALUE_CATEGORY_CODE]);

    expect(levels(needs)).toEqual({ availability: 'medium', integrity: 'high', confidentiality: 'very_high', traceability: 'very_high' });
    expect(needs.integrity?.categoryCodes).toEqual(['personal-data', REGULATED_BUSINESS_VALUE_CATEGORY_CODE]);
  });

  it('should cap a raised need at very high and keep regulated out of a need it did not move', () => {
    const needs = resolveEffectiveSecurityNeeds(UNRATED, [REGULATED_BUSINESS_VALUE_CATEGORY_CODE, 'payment-card-data']);

    expect(needs.confidentiality).toEqual({ level: 'very_high', origin: 'defaulted', categoryCodes: ['payment-card-data'] });
  });

  it('should raise traceability to at least high when regulated is ticked', () => {
    const needs = resolveEffectiveSecurityNeeds(UNRATED, ['operations-and-services', REGULATED_BUSINESS_VALUE_CATEGORY_CODE]);

    expect(levels(needs)).toEqual({ availability: 'very_high', integrity: 'very_high', confidentiality: 'medium', traceability: 'high' });
  });

  it('should give high on every criterion when regulated is ticked alone', () => {
    const needs = resolveEffectiveSecurityNeeds(UNRATED, [REGULATED_BUSINESS_VALUE_CATEGORY_CODE]);

    expect(levels(needs)).toEqual({ availability: 'high', integrity: 'high', confidentiality: 'high', traceability: 'high' });
    expect(needs.availability?.categoryCodes).toEqual([REGULATED_BUSINESS_VALUE_CATEGORY_CODE]);
  });

  it('should let a rated need replace the default on its criterion only, even a lower one', () => {
    const needs = resolveEffectiveSecurityNeeds({ ...UNRATED, confidentiality: 'low' }, ['proprietary-information']);

    expect(needs.confidentiality).toEqual({ level: 'low', origin: 'rated', categoryCodes: [] });
    expect(needs.integrity).toEqual({ level: 'high', origin: 'defaulted', categoryCodes: ['proprietary-information'] });
  });

  it('should have no need without a category or a rating', () => {
    expect(resolveEffectiveSecurityNeeds(UNRATED, [])).toEqual(UNRATED);
  });

  it('should read the rated needs alone when no category carries a profile', () => {
    const needs = resolveEffectiveSecurityNeeds({ ...UNRATED, availability: 'high' }, ['unknown-category']);

    expect(levels(needs)).toEqual({ ...UNRATED, availability: 'high' });
  });
});
