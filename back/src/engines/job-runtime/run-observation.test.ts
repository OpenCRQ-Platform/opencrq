import { schema } from '@app/module';
import { describe, expect, it } from 'vitest';
import { endsWithin, fakePgPool, HANG } from '../db/fake-pg-pool-fixtures';
import { createRunObservation, finalizeRunObservation } from './run-observation';

describe('run observation', () => {
  it('should hand the handler a Drizzle instance whose statements are EXPLAINed on the pool', async () => {
    const queries: Array<string> = [];
    // Drizzle sends a prepared-query object, the recorder's EXPLAIN a plain string.
    const fakePool = {
      query: (query: string | { text: string }) => {
        const sqlText = typeof query === 'string' ? query : query.text;
        queries.push(sqlText);
        return Promise.resolve({
          rows: sqlText.startsWith('EXPLAIN')
            ? [{ 'QUERY PLAN': [{ Plan: { 'Node Type': 'Seq Scan', 'Relation Name': 'cve' } }] }]
            : [],
          rowCount: 0,
        });
      },
    };
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- minimal fake; drizzle only calls query()
    const observation = createRunObservation(fakePool as never);
    await observation.db.select({ id: schema.cve.id }).from(schema.cve);
    const resolved = await observation.recorder.resolve();

    expect(queries.filter((sqlText) => !sqlText.startsWith('EXPLAIN'))).toHaveLength(1);
    expect(queries.find((sqlText) => !sqlText.startsWith('EXPLAIN'))).toContain('"cve"');
    expect(queries.some((sqlText) => sqlText.startsWith('EXPLAIN (FORMAT JSON) ') && sqlText.includes('"cve"'))).toBe(true);
    expect(resolved.reads).toEqual(['cve']);
  });

  it('should give back the connection of a run transaction whose begin fails, so the pool still ends', async () => {
    const pool = fakePgPool({ failBegin: true, statements: [] });
    const observation = createRunObservation(pool);

    await expect(observation.db.transaction(() => Promise.resolve(1))).rejects.toThrow('Failed query: begin');

    expect(await endsWithin(pool, 200)).not.toBe(HANG);
  });

  it('should give back the connection of the persistence transaction whose begin fails, so the pool still ends', async () => {
    const pool = fakePgPool({ failBegin: true, statements: [] });
    const observation = createRunObservation(pool);

    await expect(finalizeRunObservation(pool, observation, 'kind', '01a043da-ff47-72c2-aaa4-7da56d85c83e', false, () => undefined))
      .rejects.toThrow('Failed query: begin');

    expect(await endsWithin(pool, 200)).not.toBe(HANG);
  });
});
