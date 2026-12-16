import { describe, expect, it, vi } from 'vitest';
import type { ReaderAuthorization } from '../xtm/xtm-providers';

const { logWarn } = vi.hoisted(() => ({ logWarn: vi.fn() }));
vi.mock('../../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logWarn }),
}));

const { readThirdPartyReports, THIRD_PARTY_REPORTS_LIMIT } = await import('./opencti-reports');
const { ReaderTokenUnavailable } = await import('../../xtm-one/xtm-one-token-exchange');

const CONNECTION = { url: 'http://opencti:8080/', token: 'connector-token' };
const ORGANIZATION = 'identity--4f1c2a7e-9b3d-5e61-a0c4-7d2f8e9b1a30';
const ORGANIZATION_INTERNAL_ID = 'ce7fbfb6-1010-4ab6-b45d-e6899fa1297b';
const READER: ReaderAuthorization = () => Promise.resolve('reader-token');

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** OpenCTI answering the organization lookup, then the reports query, each with the given status and body. */
const answering = (organization: [number, unknown], reports: [number, unknown] = [200, { data: { reports: { edges: [] } } }]) => {
  const answers = [organization, reports];
  return vi.fn((_url: string, _init: RequestInit) => {
    const [status, body] = answers.shift() ?? [500, {}];
    return Promise.resolve(json(status, body));
  });
};

const FOUND: [number, unknown] = [200, { data: { stixCoreObject: { id: ORGANIZATION_INTERNAL_ID } } }];

const report = (stixId: string, published: string | null, threats: Array<{ standard_id: string, main: string }> = []) => ({
  node: {
    standard_id: stixId,
    name: `Report ${stixId}`,
    published,
    createdBy: { name: 'CERT-EU' },
    objects: { edges: threats.map(({ standard_id, main }) => ({ node: { standard_id, representative: { main } } })) },
  },
});

const reportsAnswer = (edges: Array<unknown>): [number, unknown] => [200, { data: { reports: { edges } } }];

const variablesOf = (call: [string, RequestInit] | undefined): Record<string, unknown> => JSON.parse(String(call?.[1].body)).variables;

describe('readThirdPartyReports', () => {
  it('should ask OpenCTI as the reader for the reports containing the organization, newest published first, as OpenCTI orders them', async () => {
    const fetchImpl = answering(FOUND, reportsAnswer([
      report('report--b', '2026-11-20T00:00:00.000Z', [{ standard_id: 'campaign--2', main: 'Cobalt Meridian' }, { standard_id: 'campaign--2', main: 'Cobalt Meridian' }]),
      report('report--a', '2026-10-01T00:00:00.000Z', [{ standard_id: 'intrusion-set--1', main: 'Glass Lantern' }]),
    ]));

    const result = await readThirdPartyReports(CONNECTION, READER, ORGANIZATION, fetchImpl);

    expect(result).toEqual({
      available: true,
      truncated: false,
      reports: [
        { stixId: 'report--b', title: 'Report report--b', publishedAt: '2026-11-20T00:00:00.000Z', authorName: 'CERT-EU', citedThreats: [{ stixId: 'campaign--2', name: 'Cobalt Meridian' }] },
        { stixId: 'report--a', title: 'Report report--a', publishedAt: '2026-10-01T00:00:00.000Z', authorName: 'CERT-EU', citedThreats: [{ stixId: 'intrusion-set--1', name: 'Glass Lantern' }] },
      ],
    });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://opencti:8080/graphql');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer reader-token');
    expect(variablesOf(fetchImpl.mock.calls[0])).toEqual({ id: ORGANIZATION });
    const reportsCall = fetchImpl.mock.calls[1];
    expect(String(reportsCall?.[1].body)).toContain('orderBy: published, orderMode: desc');
    expect(variablesOf(reportsCall)).toMatchObject({
      first: THIRD_PARTY_REPORTS_LIMIT + 1,
      filters: { filters: [{ key: ['objects'], values: [ORGANIZATION_INTERNAL_ID] }] },
    });
  });

  it('should list the latest reports only, and say so, when OpenCTI holds more than the limit', async () => {
    const edges = Array.from({ length: THIRD_PARTY_REPORTS_LIMIT + 1 }, (_, index) => report(`report--${index}`, null));

    const result = await readThirdPartyReports(CONNECTION, READER, ORGANIZATION, answering(FOUND, reportsAnswer(edges)));

    expect(result).toMatchObject({ available: true, truncated: true });
    expect(result.available && result.reports.map((r) => r.stixId).at(-1)).toBe(`report--${THIRD_PARTY_REPORTS_LIMIT - 1}`);
  });

  it('should answer no report, without asking for any, when the reader may not see the organization', async () => {
    const fetchImpl = answering([200, { data: { stixCoreObject: null } }]);

    expect(await readThirdPartyReports(CONNECTION, READER, ORGANIZATION, fetchImpl)).toEqual({ available: true, reports: [], truncated: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a refused organization lookup', answering([500, {}])],
    ['a refused reports query', answering(FOUND, [403, {}])],
    ['a GraphQL refusal', answering(FOUND, [200, { errors: [{ message: 'Forbidden' }], data: null }])],
    ['an organization of another shape', answering([200, { data: { stixCoreObject: { name: 'no id' } } }])],
    ['reports of another shape', answering(FOUND, [200, { data: { reports: 'reports' } }])],
    ['an unreachable OpenCTI', vi.fn(() => Promise.reject(new TypeError('fetch failed')))],
  ])('should say OpenCTI is unavailable on %s, never that no report names the organization', async (_case, fetchImpl) => {
    logWarn.mockClear();

    expect(await readThirdPartyReports(CONNECTION, READER, ORGANIZATION, fetchImpl)).toEqual({ available: false, issue: 'unavailable' });
    expect(logWarn).toHaveBeenCalled();
  });

  it.each([
    ['the organization lookup', answering([200, { errors: [{ message: 'You must be logged in', extensions: { code: 'AUTH_REQUIRED' } }], data: null }])],
    ['the reports query', answering(FOUND, [200, { errors: [{ message: 'You must be logged in', extensions: { code: 'AUTH_REQUIRED' } }], data: null }])],
  ])('should say OpenCTI does not recognise the reader when it refuses %s as nobody\'s', async (_case, fetchImpl) => {
    expect(await readThirdPartyReports(CONNECTION, READER, ORGANIZATION, fetchImpl)).toEqual({ available: false, issue: 'no_account' });
  });

  it('should say why the reader has no token for OpenCTI, without asking it', async () => {
    const fetchImpl = answering(FOUND);
    const refusedBy = (refusal: 'user' | 'audience' | 'caller'): ReaderAuthorization => () => Promise.reject(new ReaderTokenUnavailable('refused', refusal));

    expect(await readThirdPartyReports(CONNECTION, refusedBy('user'), ORGANIZATION, fetchImpl)).toEqual({ available: false, issue: 'no_account' });
    expect(await readThirdPartyReports(CONNECTION, refusedBy('audience'), ORGANIZATION, fetchImpl)).toEqual({ available: false, issue: 'not_linked' });
    expect(await readThirdPartyReports(CONNECTION, refusedBy('caller'), ORGANIZATION, fetchImpl)).toEqual({ available: false, issue: 'platform_refused' });
    expect(logWarn).toHaveBeenCalledWith('OpenCTI reports of a third party unreadable', { issue: 'platform_refused', reason: 'refused' });
    expect(await readThirdPartyReports(CONNECTION, () => Promise.resolve(null), ORGANIZATION, fetchImpl)).toEqual({ available: false, issue: 'unavailable' });
    expect(await readThirdPartyReports(undefined, READER, ORGANIZATION, fetchImpl)).toEqual({ available: false, issue: 'unavailable' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
