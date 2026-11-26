import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TENANT_ID, signInAsFirstAdmin } from '../../helpers/sign-in';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { db } from '../../setup/db';
import { truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';

const TLP_RED = 'marking-definition--5e57c739-391a-4eb3-b6be-7d15ca92d5ed';

/** XTM One and API clients manage markings through these routes alone, so a refusal must reach them as a client error. */
describe('Marking definitions (HTTP/tRPC)', () => {
  let client: ReturnType<typeof createTrpcTestClient>;
  let redId: string;
  const tenant = { tenantId: DEFAULT_TENANT_ID };

  beforeEach(async () => {
    await truncateAllTables(db);
    client = createTrpcTestClient(await getTestServer());
    await signInAsFirstAdmin(client);
    const list = await client.query('markingDefinitions.listMarkingDefinitions', undefined, tenant);
    redId = list.json.result.data.find((marking: { stixId: string }) => marking.stixId === TLP_RED).id;
  });

  it('should answer NOT_FOUND for a marking the tenant does not hold', async () => {
    const res = await client.mutation('markingDefinitions.deleteMarkingDefinition', { id: uuidv7() }, tenant);

    expect(res.json.error.data.code).toBe('NOT_FOUND');
  });

  it('should answer BAD_REQUEST to the deletion of a default marking', async () => {
    const res = await client.mutation('markingDefinitions.deleteMarkingDefinition', { id: redId }, tenant);

    expect(res.json.error.data.code).toBe('BAD_REQUEST');
  });

  it('should answer BAD_REQUEST to a change of rank of a default marking', async () => {
    const res = await client.mutation('markingDefinitions.updateMarkingDefinition', { id: redId, order: 1 }, tenant);

    expect(res.json.error.data.code).toBe('BAD_REQUEST');
  });
});
