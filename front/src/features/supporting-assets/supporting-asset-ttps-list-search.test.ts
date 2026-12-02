import { describe, expect, it } from 'vitest';
import { supportingAssetTtpsListSearchSchema } from './supporting-asset-ttps-list-search';

describe('supportingAssetTtpsListSearchSchema', () => {
  it('should keep a verdict that has a tile', () => {
    expect(supportingAssetTtpsListSearchSchema.parse({ verdict: 'exposed' })).toEqual({ verdict: 'exposed' });
  });

  it.each([['out_of_category'], ['anything'], [42]])('should drop %s, which no tile filters on', (verdict) => {
    expect(supportingAssetTtpsListSearchSchema.parse({ verdict })).toEqual({ verdict: undefined });
  });

  it('should default to no verdict', () => {
    expect(supportingAssetTtpsListSearchSchema.parse({}).verdict).toBeUndefined();
  });
});
