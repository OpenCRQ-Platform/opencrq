import { describe, expect, it } from 'vitest';
import { primaryAssetDependenciesListSearchSchema } from './primary-asset-dependencies-list-search';
import { supportingAssetDependenciesListSearchSchema } from './supporting-asset-dependencies-list-search';

describe('supportingAssetDependenciesListSearchSchema', () => {
  it('reads the hops of the address, and the default for one that is no choice', () => {
    expect(supportingAssetDependenciesListSearchSchema.parse({ hops: 3 }).hops).toBe(3);
    expect(supportingAssetDependenciesListSearchSchema.parse({ hops: 'all' }).hops).toBe('all');
    expect(supportingAssetDependenciesListSearchSchema.parse({ hops: 99 }).hops).toBe(supportingAssetDependenciesListSearchSchema.parse({}).hops);
    expect(supportingAssetDependenciesListSearchSchema.parse({ hops: 'deep' }).hops).toBe(1);
  });
});

describe('primaryAssetDependenciesListSearchSchema', () => {
  it('reads the direction and the hops of the address, with defaults for a missing or invented one', () => {
    expect(primaryAssetDependenciesListSearchSchema.parse({ direction: 'providers', hops: 2 })).toMatchObject({ direction: 'providers', hops: 2 });
    expect(primaryAssetDependenciesListSearchSchema.parse({ direction: 'sideways' }).direction).toBe('both');
    expect(primaryAssetDependenciesListSearchSchema.parse({}).direction).toBe('both');
  });
});
