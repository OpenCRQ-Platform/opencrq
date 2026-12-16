import { describe, expect, it, vi } from 'vitest';
import { QueryDependencyIndex } from '../events/query-dependency-index';
import { memoizePerRequest } from './per-request-memo';

describe('memoizePerRequest', () => {
  it('asks once for every call one request carries', async () => {
    const once = memoizePerRequest<boolean>();
    const request = {};
    const answer = vi.fn().mockResolvedValue(true);

    const answers = await Promise.all([
      once(request, 'tenant-a', answer),
      once(request, 'tenant-a', answer),
    ]);

    expect(answers).toEqual([true, true]);
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it('asks again on the next request, so a change is never carried over', async () => {
    const once = memoizePerRequest<boolean>();
    const answer = vi.fn().mockResolvedValue(true);

    await once({}, 'tenant-a', answer);
    await once({}, 'tenant-a', answer);

    expect(answer).toHaveBeenCalledTimes(2);
  });

  it('answers each key a single request names, and keeps a refusal', async () => {
    const once = memoizePerRequest<boolean>();
    const request = {};

    await expect(once(request, 'tenant-a', () => Promise.resolve(true))).resolves.toBe(true);
    await expect(once(request, 'tenant-b', () => Promise.resolve(false))).resolves.toBe(false);
    await expect(once(request, 'tenant-b', () => Promise.resolve(true))).resolves.toBe(false);
  });

  it('keeps the answers of two memos apart on the same request', async () => {
    const first = memoizePerRequest<boolean>();
    const second = memoizePerRequest<boolean>();
    const request = {};

    await first(request, 'tenant-a', () => Promise.resolve(true));

    await expect(second(request, 'tenant-a', () => Promise.resolve(false))).resolves.toBe(false);
  });

  it('subscribes none of the calls sharing the answer to what it reads, whichever runs first', async () => {
    const plans: Record<string, Array<string>> = { 'select membership': ['tenant_users'], 'select risks': ['risks'], 'select assets': ['assets'] };
    const index = new QueryDependencyIndex({
      explain: (sqlText) => Promise.resolve([{ Plan: { 'Node Type': 'Seq Scan', 'Relation Name': plans[sqlText.replace('EXPLAIN (GENERIC_PLAN, FORMAT JSON) ', '')][0] } }]),
      attributionDeadlineMs: null,
    });
    const once = memoizePerRequest<boolean>();
    const request = {};
    const call = (procedure: string, statement: string) => index.observe(procedure, async () => {
      await once(request, 'tenant-a', async () => {
        await Promise.resolve();
        index.logQuery('select membership');
        return true;
      });
      index.logQuery(statement);
      return { ok: true };
    });

    await Promise.all([call('risks.list', 'select risks'), call('assets.list', 'select assets')]);

    expect(index.readsOf('risks.list')).toEqual(['risks']);
    expect(index.readsOf('assets.list')).toEqual(['assets']);
  });
});
