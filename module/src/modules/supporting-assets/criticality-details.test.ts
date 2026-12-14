import { describe, expect, it } from 'vitest';
import type { DerivedCriticality } from '../asset-dependencies/derived-criticality';
import type { CriticalityDetailsInputs } from './criticality-details';
import { criticalityDetailsOf } from './criticality-details';

const NOTHING_DERIVED: DerivedCriticality = { level: null, criterion: null, criteria: [] };

const businessContext = (level: DerivedCriticality['level']): DerivedCriticality => (level === null ? NOTHING_DERIVED : {
  level,
  criterion: 'confidentiality',
  criteria: [{ criterion: 'confidentiality', level, origins: [{ primaryAssetId: 'p1', primaryAssetName: 'Payroll', roles: ['stores'] }] }],
});

const kim = { id: 'i1', name: 'Kim Durand', derivedName: null, criticality: 'very_high' as const };

const inputs = (overrides: Partial<CriticalityDetailsInputs>): CriticalityDetailsInputs => ({
  stored: 'unknown', manual: null, reports: [], lift: null, businessContext: NOTHING_DERIVED, ...overrides,
});

describe('criticalityDetailsOf', () => {
  it('should name every connector reporting the declared band', () => {
    const details = criticalityDetailsOf(inputs({
      stored: 'high',
      reports: [{ source: 'microsoft_graph', reportedCriticality: 'high' }, { source: 'tenable', reportedCriticality: 'low' }],
    }));

    expect(details.declared).toEqual({ criticality: 'high', origin: { kind: 'connector', sources: ['microsoft_graph'] } });
    expect(details.retained).toEqual({ criticality: 'high', origin: 'declared' });
  });

  it('should retain the business context when it outranks the declared criticality', () => {
    const details = criticalityDetailsOf(inputs({ stored: 'low', reports: [{ source: 'microsoft_graph', reportedCriticality: 'low' }], businessContext: businessContext('very_high') }));

    expect(details.retained).toEqual({ criticality: 'very_high', origin: 'business_context' });
    expect(details.declared.criticality).toBe('low');
  });

  it('should keep the declared criticality on a tie with the business context', () => {
    expect(criticalityDetailsOf(inputs({ stored: 'high', reports: [{ source: 'microsoft_graph', reportedCriticality: 'high' }], businessContext: businessContext('high') })).retained)
      .toEqual({ criticality: 'high', origin: 'declared' });
  });

  it('should set the lift apart from the declared criticality and retain it when it is the highest', () => {
    const details = criticalityDetailsOf(inputs({
      stored: 'high',
      reports: [{ source: 'microsoft_graph', reportedCriticality: 'low' }],
      lift: { criticality: 'high', identity: kim },
      businessContext: businessContext('medium'),
    }));

    expect(details.declared).toEqual({ criticality: 'low', origin: { kind: 'connector', sources: ['microsoft_graph'] } });
    expect(details.technicalRelations).toEqual({ criticality: 'high', identity: kim, counted: true });
    expect(details.retained).toEqual({ criticality: 'high', origin: 'technical_relations' });
  });

  it('should name the business context when it gives the same level as the lift', () => {
    const details = criticalityDetailsOf(inputs({
      stored: 'high',
      reports: [{ source: 'microsoft_graph', reportedCriticality: 'low' }],
      lift: { criticality: 'high', identity: kim },
      businessContext: businessContext('high'),
    }));

    expect(details.retained).toEqual({ criticality: 'high', origin: 'business_context' });
  });

  it('should name XTM One among the sources of a declared criticality it reports', () => {
    expect(criticalityDetailsOf(inputs({ stored: 'high', reports: [{ source: 'xtm_one', reportedCriticality: 'high' }] })).declared)
      .toEqual({ criticality: 'high', origin: { kind: 'connector', sources: ['xtm_one'] } });
  });

  it('should not count a lift a value saved by hand overrides', () => {
    const setAt = new Date('2026-12-02T10:00:00Z');
    const details = criticalityDetailsOf(inputs({
      stored: 'low',
      manual: { criticality: 'low', setByUserName: 'Alex Martin', setAt },
      lift: { criticality: 'high', identity: kim },
    }));

    expect(details.declared).toEqual({ criticality: 'low', origin: { kind: 'manual', setByUserName: 'Alex Martin', setAt } });
    expect(details.technicalRelations?.counted).toBe(false);
    expect(details.retained).toEqual({ criticality: 'low', origin: 'declared' });
  });

  it('should read an asset nothing states as unknown', () => {
    expect(criticalityDetailsOf(inputs({}))).toEqual({
      retained: { criticality: 'unknown', origin: 'declared' },
      declared: { criticality: 'unknown', origin: { kind: 'unknown' } },
      businessContext: NOTHING_DERIVED,
      technicalRelations: null,
    });
  });
});
