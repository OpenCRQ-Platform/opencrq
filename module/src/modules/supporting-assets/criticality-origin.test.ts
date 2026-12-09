import { describe, expect, it } from 'vitest';
import type { AssetCriticality } from './constants';
import type { AssetObservation } from './types';
import { resolveAssetAttributes } from './attribute-resolution';
import { declaredCriticalityOrigin } from './criticality-origin';

const identity = { id: 'identity-1', name: 'Alice', derivedName: null };

describe('declaredCriticalityOrigin', () => {
  it('should say nothing of an unknown criticality', () => {
    expect(declaredCriticalityOrigin('unknown', { manual: null, reports: [], lift: null })).toEqual({ kind: 'unknown' });
  });

  it('should name a value saved by hand before any connector', () => {
    expect(declaredCriticalityOrigin('high', { manual: 'high', reports: [{ source: 'microsoft-graph', reportedCriticality: 'very_high' }], lift: null }))
      .toEqual({ kind: 'manual' });
  });

  it('should name every connector reporting the declared band, once each', () => {
    expect(declaredCriticalityOrigin('high', {
      manual: null,
      reports: [
        { source: 'microsoft-graph', reportedCriticality: 'high' },
        { source: 'microsoft-graph', reportedCriticality: 'high' },
        { source: 'openaev', reportedCriticality: 'low' },
        { source: null, reportedCriticality: 'high' },
      ],
      lift: { criticality: 'high', identity },
    })).toEqual({ kind: 'connector', sources: ['microsoft-graph'] });
  });

  it('should name the identity when its lift gives the band', () => {
    expect(declaredCriticalityOrigin('very_high', { manual: null, reports: [{ source: 'microsoft-graph', reportedCriticality: 'low' }], lift: { criticality: 'very_high', identity } }))
      .toEqual({ kind: 'identity', identity });
  });
});

describe('declaredCriticalityOrigin against resolveAssetAttributes', () => {
  const observation = (source: string, reportedCriticality: AssetCriticality): AssetObservation => ({
    id: `obs-${source}`,
    connectorId: null,
    source,
    origin: 'connector',
    sourceAssetId: `asset-${source}`,
    reportedName: null,
    reportedCategoryId: 'host',
    reportedSubcategoryId: null,
    reportedDescription: null,
    reportedExposure: 'unknown',
    reportedCriticality,
    externalReference: null,
    reportedUrl: null,
    reportedLinkedPerson: null,
    firstSeenAt: null,
    lastSeenAt: null,
    sourceLastActivityAt: new Date(0),
  });

  const cases: Array<{
    name: string,
    reports: Array<[string, AssetCriticality]>,
    manual: AssetCriticality | null,
    lift: AssetCriticality | null,
    winner: ReturnType<typeof declaredCriticalityOrigin>,
  }> = [
    { name: 'a value saved by hand below every reading', reports: [['microsoft-graph', 'very_high']], manual: 'low', lift: 'high', winner: { kind: 'manual' } },
    { name: 'the most severe connector', reports: [['microsoft-graph', 'medium'], ['openaev', 'high']], manual: null, lift: 'low', winner: { kind: 'connector', sources: ['openaev'] } },
    { name: 'two connectors tied', reports: [['microsoft-graph', 'high'], ['openaev', 'high']], manual: null, lift: null, winner: { kind: 'connector', sources: ['microsoft-graph', 'openaev'] } },
    { name: 'a lift above every connector', reports: [['microsoft-graph', 'medium']], manual: null, lift: 'very_high', winner: { kind: 'identity', identity } },
    { name: 'a connector tied with the lift', reports: [['microsoft-graph', 'high']], manual: null, lift: 'high', winner: { kind: 'connector', sources: ['microsoft-graph'] } },
    { name: 'nothing known', reports: [['microsoft-graph', 'unknown']], manual: null, lift: null, winner: { kind: 'unknown' } },
  ];

  it.each(cases)('should name the source whose band resolveAssetAttributes keeps: $name', ({ reports, manual, lift, winner }) => {
    const { criticality } = resolveAssetAttributes(
      reports.map(([source, reported]) => observation(source, reported)),
      manual === null ? [] : [{ attribute: 'criticality', value: manual }],
      lift,
    );

    const origin = declaredCriticalityOrigin(criticality, {
      manual,
      reports: reports.map(([source, reportedCriticality]) => ({ source, reportedCriticality })),
      lift: lift === null ? null : { criticality: lift, identity },
    });

    expect(origin).toEqual(winner);
  });
});
