import { describe, expect, it, vi } from 'vitest';
import type { XtmOneReaderHeaders } from '../xtm/xtm-providers';

const { logWarn } = vi.hoisted(() => ({ logWarn: vi.fn() }));
vi.mock('../../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logWarn }),
}));

const { CTEM_CASES_PAGE_SIZE, MAX_ASKED_NAMES, readThirdPartyCtemCases } = await import('./xtm-one-cases');

const XTM_ONE = 'http://xtm-one:8100/';
const READER: XtmOneReaderHeaders = () => Promise.resolve({ Authorization: 'Bearer reader-jwt', 'X-Platform-Id': 'opencrq' });
const INGEST = { id: '0193a0b4-0000-7000-8000-00000000000a', names: ['Ledgerline Ingestion API', 'ingest.ledgerline.example'] };
const FILES = { id: '0193a0b4-0000-7000-8000-00000000000b', names: ['Ledgerline Secure File Drop'] };

const caseRow = (id: string, extra: Record<string, unknown> = {}) => ({
  id, title: `Case ${id}`, state: 'remediating', priority: 'high', owner_user_id: 'owner-1', created_at: '2026-11-20T10:00:00Z', ...extra,
});

/** XTM One answering each `asset` with the cases given for it, or the status given. */
const xtmOne = (byAsset: Record<string, Array<unknown> | number>) => vi.fn((url: string, _init: RequestInit) => {
  const asset = new URL(url).searchParams.get('asset') ?? '';
  const answer = byAsset[asset] ?? [];
  return Promise.resolve(typeof answer === 'number'
    ? new Response('{}', { status: answer })
    : new Response(JSON.stringify({ cases: answer, counts: {} }), { status: 200 }));
});

describe('readThirdPartyCtemCases', () => {
  it('should ask XTM One as the reader for each endpoint name, and list a case named by several once, with every endpoint it names', async () => {
    const fetchImpl = xtmOne({
      'Ledgerline Ingestion API': [caseRow('case-1'), caseRow('case-2', { state: 'resolved', priority: null, owner_user_id: null })],
      'ingest.ledgerline.example': [caseRow('case-1')],
      'Ledgerline Secure File Drop': [caseRow('case-1'), caseRow('case-3')],
    });

    const result = await readThirdPartyCtemCases(XTM_ONE, READER, [INGEST, FILES], fetchImpl);

    expect(result).toEqual({
      available: true,
      truncated: false,
      cases: [
        { id: 'case-1', title: 'Case case-1', state: 'remediating', priority: 'high', ownerUserId: 'owner-1', openedAt: '2026-11-20T10:00:00.000Z', url: 'http://xtm-one:8100/ctem/cases/case-1', endpointIds: [INGEST.id, FILES.id] },
        { id: 'case-2', title: 'Case case-2', state: 'resolved', priority: null, ownerUserId: null, openedAt: '2026-11-20T10:00:00.000Z', url: 'http://xtm-one:8100/ctem/cases/case-2', endpointIds: [INGEST.id] },
        { id: 'case-3', title: 'Case case-3', state: 'remediating', priority: 'high', ownerUserId: 'owner-1', openedAt: '2026-11-20T10:00:00.000Z', url: 'http://xtm-one:8100/ctem/cases/case-3', endpointIds: [FILES.id] },
      ],
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://xtm-one:8100/api/v1/ctem-cases?asset=Ledgerline+Ingestion+API&limit=200&offset=0');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer reader-jwt');
    expect(new Headers(init.headers).get('X-Platform-Id')).toBe('opencrq');
  });

  it('should read the next pages of a name, and say the list is cut past the last one', async () => {
    const full = (prefix: string) => Array.from({ length: CTEM_CASES_PAGE_SIZE }, (_, index) => caseRow(`${prefix}-${index}`));
    const fetchImpl = vi.fn((url: string, _init: RequestInit) => {
      const offset = Number(new URL(url).searchParams.get('offset'));
      return Promise.resolve(new Response(JSON.stringify({ cases: full(`page-${offset}`) }), { status: 200 }));
    });

    const result = await readThirdPartyCtemCases(XTM_ONE, READER, [FILES], fetchImpl);

    expect(result).toMatchObject({ available: true, truncated: true });
    expect(result.available && result.cases).toHaveLength(5 * CTEM_CASES_PAGE_SIZE);
  });

  it('should ask no more than the cap of names, in the third party\'s order, and say the list is cut', async () => {
    const endpoints = Array.from({ length: MAX_ASKED_NAMES + 5 }, (_, index) => ({ id: `endpoint-${index}`, names: [`host-${index}`] }));
    const fetchImpl = xtmOne({});

    const result = await readThirdPartyCtemCases(XTM_ONE, READER, endpoints, fetchImpl);

    expect(result).toEqual({ available: true, cases: [], truncated: true });
    expect(fetchImpl.mock.calls.map(([url]) => new URL(url).searchParams.get('asset'))).toEqual(endpoints.slice(0, MAX_ASKED_NAMES).map((endpoint) => endpoint.names[0]));
  });

  it('should stop asking, and abort the calls under way, once one name fails', async () => {
    const endpoints = Array.from({ length: 12 }, (_, index) => ({ id: `endpoint-${index}`, names: [`host-${index}`] }));
    const signals: Array<AbortSignal | null | undefined> = [];
    const fetchImpl = vi.fn((url: string, init: RequestInit) => {
      signals.push(init.signal);
      if (new URL(url).searchParams.get('asset') === 'host-0') {
        return Promise.resolve(new Response('{}', { status: 500 }));
      }
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    });

    expect(await readThirdPartyCtemCases(XTM_ONE, READER, endpoints, fetchImpl)).toEqual({ available: false });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(signals.every((signal) => signal?.aborted === true)).toBe(true);
  });

  it.each([
    ['a refused read of one name', xtmOne({ 'Ledgerline Secure File Drop': 403 })],
    ['an answer of another shape', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ items: [] }), { status: 200 })))],
    ['an unreachable XTM One', vi.fn(() => Promise.reject(new TypeError('fetch failed')))],
  ])('should say XTM One is unavailable on %s, never list the cases of the other names', async (_case, fetchImpl) => {
    logWarn.mockClear();

    expect(await readThirdPartyCtemCases(XTM_ONE, READER, [INGEST, FILES], fetchImpl)).toEqual({ available: false });
    expect(logWarn).toHaveBeenCalled();
  });

  it('should say XTM One is unavailable without asking it, when it is not configured or nobody can sign for the reader', async () => {
    const fetchImpl = xtmOne({});

    expect(await readThirdPartyCtemCases(null, READER, [INGEST], fetchImpl)).toEqual({ available: false });
    expect(await readThirdPartyCtemCases(XTM_ONE, () => Promise.resolve(null), [INGEST], fetchImpl)).toEqual({ available: false });
    expect(await readThirdPartyCtemCases(XTM_ONE, () => Promise.reject(new Error('signing failed')), [INGEST], fetchImpl)).toEqual({ available: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
