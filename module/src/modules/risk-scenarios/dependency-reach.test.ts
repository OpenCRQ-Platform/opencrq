import { describe, expect, it } from 'vitest';
import type { PrimaryToPrimaryLinkStrength } from '../asset-dependencies/link-strengths';
import { primaryAssetsSupported, weakestLinksFromTargets } from './dependency-reach';

const link = (dependentId: string, providerId: string, strength: PrimaryToPrimaryLinkStrength) => ({ id: `${dependentId}>${providerId}`, dependentId, providerId, strength });

describe('weakestLinksFromTargets', () => {
  it('reads each provider along its shortest chain, the strongest of equal ones, and never past a target', () => {
    const weakest = weakestLinksFromTargets(['support'], [
      link('support', 'saas', 'critical'),
      link('saas', 'hosting', 'important'),
      link('support', 'ledger', 'minor'),
      link('ledger', 'hosting', 'critical'),
      link('hosting', 'support', 'critical'),
    ]);

    expect(Object.fromEntries(weakest)).toEqual({ saas: 'critical', ledger: 'minor', hosting: 'important' });
  });

  it('counts an unknown link as the weakest', () => {
    const weakest = weakestLinksFromTargets(['support'], [link('support', 'saas', 'unknown'), link('saas', 'hosting', 'minor')]);

    expect(weakest.get('hosting')).toBe('unknown');
  });
});

describe('primaryAssetsSupported', () => {
  it('gives a supporting asset the primary assets of the supporting assets depending on it, through a cycle too', () => {
    const supported = primaryAssetsSupported(
      [{ supportingAssetId: 'app', primaryAssetId: 'billing' }, { supportingAssetId: 'db', primaryAssetId: 'ledger' }],
      [
        { providerAssetId: 'db', dependentAssetId: 'app' },
        { providerAssetId: 'host', dependentAssetId: 'db' },
        { providerAssetId: 'app', dependentAssetId: 'host' },
      ],
    );

    expect([...(supported.get('host') ?? [])].sort()).toEqual(['billing', 'ledger']);
    expect([...(supported.get('app') ?? [])].sort()).toEqual(['billing', 'ledger']);
  });
});
