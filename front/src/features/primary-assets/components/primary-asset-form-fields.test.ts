import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ResolverOptions } from 'react-hook-form';
import type { PrimaryAssetFormValues } from './primary-asset-form-fields';
import { emptyPrimaryAssetFormValues, primaryAssetPartInputFrom, primaryAssetPartResolver } from './primary-asset-form-fields';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const RESOLVER_OPTIONS: ResolverOptions<PrimaryAssetFormValues> = { fields: {}, shouldUseNativeValidation: false };

describe('primaryAssetPartInputFrom', () => {
  it('should send the sensitivity lifetime with the security needs', () => {
    const values = { ...emptyPrimaryAssetFormValues(), availability: 'high' as const, sensitivityLifetimeYears: 30 };

    expect(primaryAssetPartInputFrom(values, 'securityNeeds')).toEqual({
      availability: 'high',
      integrity: null,
      confidentiality: null,
      traceability: null,
      sensitivityLifetimeYears: 30,
    });
  });
});

describe('primaryAssetPartResolver', () => {
  it('should surface an out-of-range sensitivity lifetime on the security needs part', async () => {
    const values = { ...emptyPrimaryAssetFormValues(), sensitivityLifetimeYears: 500 };

    const result = await primaryAssetPartResolver('securityNeeds')(values, undefined, RESOLVER_OPTIONS);

    expect(Object.keys(result.errors)).toEqual(['sensitivityLifetimeYears']);
  });
});
