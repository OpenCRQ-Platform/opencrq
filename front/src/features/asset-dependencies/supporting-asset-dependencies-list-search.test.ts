import { describe, expect, it } from 'vitest';
import { primaryAssetDependenciesListSearchSchema } from './primary-asset-dependencies-list-search';
import { supportingAssetDependenciesListSearchSchema } from './supporting-asset-dependencies-list-search';

describe('supportingAssetDependenciesListSearchSchema', () => {
  it('reads a depth of the address, and the default for one out of range or not a number', () => {
    expect(supportingAssetDependenciesListSearchSchema.parse({ depth: 4 }).depth).toBe(4);
    expect(supportingAssetDependenciesListSearchSchema.parse({ depth: 99 }).depth).toBe(supportingAssetDependenciesListSearchSchema.parse({}).depth);
    expect(supportingAssetDependenciesListSearchSchema.parse({ depth: 'deep' }).depth).toBe(supportingAssetDependenciesListSearchSchema.parse({}).depth);
  });
});

describe('primaryAssetDependenciesListSearchSchema', () => {
  it('reads the direction and the depth of the address, with defaults for a missing or invented one', () => {
    expect(primaryAssetDependenciesListSearchSchema.parse({ direction: 'providers', depth: 2 })).toMatchObject({ direction: 'providers', depth: 2 });
    expect(primaryAssetDependenciesListSearchSchema.parse({ direction: 'sideways' }).direction).toBe('both');
    expect(primaryAssetDependenciesListSearchSchema.parse({}).direction).toBe('both');
  });
});
