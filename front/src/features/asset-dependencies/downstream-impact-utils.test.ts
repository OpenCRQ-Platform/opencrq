import { describe, expect, it } from 'vitest';
import type { PrimaryGraphLink } from './primary-asset-graph-utils';
import { downstreamImpact } from './downstream-impact-utils';

const link = (id: string, dependentAssetId: string, providerAssetId: string, strength: PrimaryGraphLink['strength']): PrimaryGraphLink => ({
  id, dependentAssetId, providerAssetId, strength, dependencyResourceTypeId: null, dependencyResourceTypeName: null,
});

const byAsset = (hits: ReturnType<typeof downstreamImpact>) => Object.fromEntries(hits.map((hit) => [hit.assetId, [hit.distance, hit.path.join('>'), hit.weakest]]));

describe('downstreamImpact', () => {
  it('reaches every asset depending on the stopped one, at any distance, and nothing it depends on', () => {
    const hits = downstreamImpact([
      link('l1', 'support', 'saas', 'critical'),
      link('l2', 'onboarding', 'support', 'important'),
      link('l3', 'saas', 'hosting', 'critical'),
    ], 'saas');

    expect(byAsset(hits)).toEqual({
      support: [1, 'saas>support', 'critical'],
      onboarding: [2, 'saas>support>onboarding', 'important'],
    });
  });

  it('keeps the shortest chain, and among equal ones the one whose weakest link is strongest', () => {
    const hits = downstreamImpact([
      link('l1', 'a', 'stop', 'minor'),
      link('l2', 'b', 'stop', 'critical'),
      link('l3', 'end', 'a', 'critical'),
      link('l4', 'end', 'b', 'important'),
      link('l5', 'far', 'end', 'critical'),
      link('l6', 'far', 'stop', 'unknown'),
    ], 'stop');

    expect(byAsset(hits).end).toEqual([2, 'stop>b>end', 'important']);
    expect(byAsset(hits).far).toEqual([1, 'stop>far', 'unknown']);
  });

  it('ends on a cycle and never lists the stopped asset', () => {
    const hits = downstreamImpact([
      link('l1', 'a', 'stop', 'critical'),
      link('l2', 'stop', 'a', 'minor'),
    ], 'stop');

    expect(hits.map((hit) => hit.assetId)).toEqual(['a']);
  });
});
