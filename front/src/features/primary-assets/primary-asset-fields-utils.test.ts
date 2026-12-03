import { describe, expect, it } from 'vitest';
import {
  businessFunctionKey,
  businessFunctionOptions,
  businessFunctionSuggestions,
  durationMinutes,
  filterByNativeFields,
  isReferenceTaken,
  isRtoAboveMtpd,
  nativeFieldCounts,
  NO_BUSINESS_FUNCTION,
  overallSecurityNeed,
  securityNeedRank,
  splitDuration,
} from './primary-asset-fields-utils';

describe('overallSecurityNeed', () => {
  it('should be null when no criterion is set', () => {
    expect(overallSecurityNeed({ availability: null, integrity: null, confidentiality: null, traceability: null })).toBeNull();
  });

  it('should take the highest level set', () => {
    expect(overallSecurityNeed({ availability: 'medium', integrity: 'high', confidentiality: 'low', traceability: null })).toBe('high');
  });

  it('should count traceability like the three others', () => {
    expect(overallSecurityNeed({ availability: 'low', integrity: null, confidentiality: 'low', traceability: 'very_high' })).toBe('very_high');
  });

  it('should be not applicable when every criterion is', () => {
    const notApplicable = 'not_applicable' as const;
    expect(overallSecurityNeed({ availability: notApplicable, integrity: notApplicable, confidentiality: notApplicable, traceability: notApplicable })).toBe('not_applicable');
  });

  it('should rank not applicable above an unset criterion and below any rating', () => {
    expect(overallSecurityNeed({ availability: 'not_applicable', integrity: null, confidentiality: null, traceability: null })).toBe('not_applicable');
    expect(overallSecurityNeed({ availability: 'not_applicable', integrity: 'low', confidentiality: 'not_applicable', traceability: null })).toBe('low');
  });
});

describe('securityNeedRank', () => {
  it('should rank an unset level below not applicable, and not applicable below low', () => {
    expect(securityNeedRank(null)).toBeLessThan(securityNeedRank('not_applicable'));
    expect(securityNeedRank('not_applicable')).toBeLessThan(securityNeedRank('low'));
    expect(securityNeedRank('high')).toBeLessThan(securityNeedRank('very_high'));
  });
});

describe('splitDuration', () => {
  it('should default a blank duration to hours', () => {
    expect(splitDuration(null)).toEqual({ amount: null, unit: 'hours' });
  });

  it('should pick the largest whole unit', () => {
    expect(splitDuration(2 * 24 * 60)).toEqual({ amount: 2, unit: 'days' });
    expect(splitDuration(36 * 60)).toEqual({ amount: 36, unit: 'hours' });
    expect(splitDuration(90)).toEqual({ amount: 90, unit: 'minutes' });
  });

  it('should read zero as minutes', () => {
    expect(splitDuration(0)).toEqual({ amount: 0, unit: 'minutes' });
  });
});

describe('durationMinutes', () => {
  it('should convert each unit to minutes', () => {
    expect(durationMinutes({ amount: 4, unit: 'hours' })).toBe(240);
    expect(durationMinutes({ amount: 1, unit: 'days' })).toBe(1440);
    expect(durationMinutes({ amount: 15, unit: 'minutes' })).toBe(15);
  });

  it('should round a fraction to the minute', () => {
    expect(durationMinutes({ amount: 1.5, unit: 'hours' })).toBe(90);
    expect(durationMinutes({ amount: 0.01, unit: 'hours' })).toBe(1);
  });

  it('should keep a blank amount blank', () => {
    expect(durationMinutes({ amount: null, unit: 'days' })).toBeNull();
  });

  it('should read back what splitDuration produced', () => {
    for (const minutes of [0, 45, 240, 1440, 2160]) {
      expect(durationMinutes(splitDuration(minutes))).toBe(minutes);
    }
  });
});

describe('isRtoAboveMtpd', () => {
  it('should flag an RTO beyond the MTPD only', () => {
    expect(isRtoAboveMtpd(480, 240)).toBe(true);
    expect(isRtoAboveMtpd(240, 240)).toBe(false);
    expect(isRtoAboveMtpd(240, null)).toBe(false);
    expect(isRtoAboveMtpd(null, 240)).toBe(false);
  });
});

describe('businessFunctionSuggestions', () => {
  it('should list each function once, trimmed and sorted', () => {
    const rows = [
      { businessFunction: 'Finance' },
      { businessFunction: ' Engineering ' },
      { businessFunction: null },
      { businessFunction: 'finance' },
      { businessFunction: '   ' },
    ];
    expect(businessFunctionSuggestions(rows)).toEqual(['Engineering', 'Finance']);
  });

  it('should treat accents as the same function', () => {
    expect(businessFunctionSuggestions([{ businessFunction: 'Ingénierie' }, { businessFunction: 'Ingenierie' }])).toEqual(['Ingénierie']);
  });
});

describe('isReferenceTaken', () => {
  const rows = [{ id: 'a', reference: 'FIN-03' }, { id: 'b', reference: null }];

  it('should find a reference another asset holds', () => {
    expect(isReferenceTaken(rows, ' FIN-03 ', null)).toBe(true);
  });

  it('should ignore the asset being edited', () => {
    expect(isReferenceTaken(rows, 'FIN-03', 'a')).toBe(false);
  });

  it('should never flag a blank reference', () => {
    expect(isReferenceTaken(rows, '  ', null)).toBe(false);
    expect(isReferenceTaken(rows, null, null)).toBe(false);
  });

  it('should keep the case, as the server does', () => {
    expect(isReferenceTaken(rows, 'fin-03', null)).toBe(false);
  });
});

describe('businessFunctionOptions', () => {
  it('should end with the option for the assets with no function when one has none', () => {
    expect(businessFunctionOptions([{ businessFunction: 'Finance' }, { businessFunction: ' ' }])).toEqual(['Finance', NO_BUSINESS_FUNCTION]);
    expect(businessFunctionOptions([{ businessFunction: 'Finance' }])).toEqual(['Finance']);
  });
});

describe('filterByNativeFields', () => {
  const unset = { availability: null, integrity: null, confidentiality: null, traceability: null };
  const rows = [
    { id: 'billing', businessFunction: 'Finance', ...unset, availability: 'high' as const },
    { id: 'payroll', businessFunction: 'finance ', ...unset, confidentiality: 'medium' as const },
    { id: 'deploy', businessFunction: 'Engineering', ...unset },
    { id: 'blank', businessFunction: null, ...unset },
    { id: 'pricelist', businessFunction: 'Sales', availability: 'not_applicable' as const, integrity: 'not_applicable' as const, confidentiality: 'not_applicable' as const, traceability: 'not_applicable' as const },
  ];
  const ids = (filtered: Array<{ id: string }>) => filtered.map((row) => row.id);

  it('should keep every row while nothing is hidden', () => {
    expect(ids(filterByNativeFields(rows, { hiddenFunctions: [], hiddenLevels: [] }))).toEqual(['billing', 'payroll', 'deploy', 'blank', 'pricelist']);
  });

  it('should drop a business function whatever its case and spaces', () => {
    expect(ids(filterByNativeFields(rows, { hiddenFunctions: ['Finance'], hiddenLevels: [] }))).toEqual(['deploy', 'blank', 'pricelist']);
  });

  it('should drop the rows with no business function when their option is hidden', () => {
    expect(ids(filterByNativeFields(rows, { hiddenFunctions: [NO_BUSINESS_FUNCTION], hiddenLevels: [] }))).toEqual(['billing', 'payroll', 'deploy', 'pricelist']);
  });

  it('should drop an overall level, the unset rows apart from the not applicable ones', () => {
    expect(ids(filterByNativeFields(rows, { hiddenFunctions: [], hiddenLevels: ['high'] }))).toEqual(['payroll', 'deploy', 'blank', 'pricelist']);
    expect(ids(filterByNativeFields(rows, { hiddenFunctions: [], hiddenLevels: ['not_set'] }))).toEqual(['billing', 'payroll', 'pricelist']);
    expect(ids(filterByNativeFields(rows, { hiddenFunctions: [], hiddenLevels: ['not_applicable'] }))).toEqual(['billing', 'payroll', 'deploy', 'blank']);
  });

  it('should combine both hidden sets', () => {
    expect(ids(filterByNativeFields(rows, { hiddenFunctions: ['finance'], hiddenLevels: ['not_set'] }))).toEqual(['pricelist']);
  });

  it('should count the rows of each function and level', () => {
    const { functions, levels } = nativeFieldCounts(rows);

    expect(functions.get(businessFunctionKey('Finance'))).toBe(2);
    expect(functions.get(NO_BUSINESS_FUNCTION)).toBe(1);
    expect(levels.get('not_set')).toBe(2);
    expect(levels.get('high')).toBe(1);
  });
});
