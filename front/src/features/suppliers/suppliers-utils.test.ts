import { describe, expect, it } from 'vitest';
import { receivedPrimaryAssets } from './suppliers-utils';

const link = (primaryAssetId: string, roles: Array<'transmits' | 'stores'>) => ({
  primaryAssetId,
  primaryAssetName: `Asset ${primaryAssetId}`,
  organizationId: 'scope',
  organizationName: 'Scope',
  roles,
});

describe('receivedPrimaryAssets', () => {
  it('should list a primary asset reached by two endpoints once, with the roles of both', () => {
    const received = receivedPrimaryAssets([
      { id: 'api', name: 'api', derivedName: null, dataLinks: [link('payroll', ['transmits'])] },
      { id: 'bucket', name: null, derivedName: 'bucket', dataLinks: [link('payroll', ['stores']), link('hr', ['stores'])] },
    ]);

    expect(received.map(({ id, roles, endpoints }) => ({ id, roles, endpoints: endpoints.map((endpoint) => endpoint.id) }))).toEqual([
      { id: 'payroll', roles: ['stores', 'transmits'], endpoints: ['api', 'bucket'] },
      { id: 'hr', roles: ['stores'], endpoints: ['bucket'] },
    ]);
  });

  it('should list nothing for endpoints carrying no primary asset\'s data', () => {
    expect(receivedPrimaryAssets([{ id: 'api', name: 'api', derivedName: null, dataLinks: [] }])).toEqual([]);
  });
});
