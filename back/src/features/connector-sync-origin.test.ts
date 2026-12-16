import { NonRetryableError } from '@app/module';
import { describe, expect, it } from 'vitest';
import { connectorSyncOrigin } from './connector-sync-origin';

const run = (payload: Record<string, unknown>) => ({ payload, tenantId: 'tenant-1', kind: 'openaev-findings-sync', interactive: true });

describe('connectorSyncOrigin', () => {
  it('runs the sync under the service account its payload names, tagged with the run', () => {
    expect(connectorSyncOrigin(run({ serviceAccountId: 'sa-1' }))).toEqual({
      type: 'connector', serviceAccountId: 'sa-1', tenantId: 'tenant-1', job: { jobKind: 'openaev-findings-sync', interactive: true },
    });
  });

  it.each([{}, { serviceAccountId: '' }, { serviceAccountId: null }])('refuses for good a payload naming no account: %j', (payload) => {
    expect(() => connectorSyncOrigin(run(payload))).toThrow(NonRetryableError);
  });
});
