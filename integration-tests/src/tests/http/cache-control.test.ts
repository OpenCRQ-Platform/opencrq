import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { signInAsFirstAdmin } from '../../helpers/sign-in';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { db } from '../../setup/db';
import { truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';

describe('Cache-Control of API responses (HTTP/tRPC)', () => {
  let client: ReturnType<typeof createTrpcTestClient>;

  beforeEach(async () => {
    await truncateAllTables(db);
    const server = await getTestServer();
    client = createTrpcTestClient(server);
    await signInAsFirstAdmin(client, { id: uuidv7(), email: 'admin@test.com' });
  });

  it('should mark a tRPC query response as not to be stored', async () => {
    const res = await client.query('getMe');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
