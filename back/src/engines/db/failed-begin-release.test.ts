import { drizzle } from 'drizzle-orm/node-postgres';
import { afterEach, describe, expect, it } from 'vitest';
import { endsWithin, fakePgPool, HANG } from './fake-pg-pool-fixtures';
import { poolReleasingFailedBegin } from './failed-begin-release';

const state = { failBegin: true, statements: [] as Array<string> };

const fakePool = () => fakePgPool(state);

describe('a transaction whose begin fails', () => {
  afterEach(() => {
    state.failBegin = true;
    state.statements = [];
  });

  it('should still leak the connection of a failed begin in drizzle itself, which poolReleasingFailedBegin exists to make up for', async () => {
    const pool = fakePool();
    await expect(drizzle(pool).transaction(() => Promise.resolve(1))).rejects.toThrow('Failed query: begin');

    expect(await endsWithin(pool, 200)).toBe(HANG);
  });

  it('should give its connection back, so the pool ends', async () => {
    const pool = fakePool();
    await expect(drizzle(poolReleasingFailedBegin(pool)).transaction(() => Promise.resolve(1))).rejects.toThrow('Failed query: begin');

    expect(await endsWithin(pool, 200)).not.toBe(HANG);
  });

  it('should commit and release a transaction that begins', async () => {
    state.failBegin = false;
    const pool = fakePool();

    await expect(drizzle(poolReleasingFailedBegin(pool)).transaction(() => Promise.resolve('done'))).resolves.toBe('done');

    expect(state.statements).toEqual(['begin', 'commit']);
    expect(await endsWithin(pool, 200)).not.toBe(HANG);
  });
});
