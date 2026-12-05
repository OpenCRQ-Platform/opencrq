import { describe, expect, it, vi } from 'vitest';
import type { ReaderAuthorization } from '../xtm/xtm-providers';

const { logWarn } = vi.hoisted(() => ({ logWarn: vi.fn() }));
vi.mock('../../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logWarn }),
}));

const { readSupplierReports } = await import('./opencti-reports');
const { ReaderTokenUnavailable } = await import('../../xtm-one/xtm-one-token-exchange');

const CONNECTION = { url: 'http://opencti:8080/', token: 'connector-token' };
const ORGANIZATION = 'identity--4f1c2a7e-9b3d-5e61-a0c4-7d2f8e9b1a30';
const READER: ReaderAuthorization = () => Promise.resolve('reader-token');

const answering = (status: number, body: unknown) => vi.fn((_url: string, _init: RequestInit) => Promise.resolve(new Response(JSON.stringify(body), { status })));

const report = (stixId: string, published: string | null, threats: Array<{ standard_id: string, main: string }> = []) => ({
  node: {
    standard_id: stixId,
    name: `Report ${stixId}`,
    published,
    createdBy: { name: 'CERT-EU' },
    objects: { edges: threats.map(({ standard_id, main }) => ({ node: { standard_id, representative: { main } } })) },
  },
});

describe('readSupplierReports', () => {
  it('should ask OpenCTI as the reader for the reports of the organization, newest published first', async () => {
    const fetchImpl = answering(200, {
      data: {
        stixCoreObject: {
          reports: {
            edges: [
              report('report--a', '2026-10-01T00:00:00.000Z', [{ standard_id: 'intrusion-set--1', main: 'Glass Lantern' }]),
              report('report--b', '2026-11-20T00:00:00.000Z', [{ standard_id: 'campaign--2', main: 'Cobalt Meridian' }, { standard_id: 'campaign--2', main: 'Cobalt Meridian' }]),
            ],
          },
        },
      },
    });

    const result = await readSupplierReports(CONNECTION, READER, ORGANIZATION, fetchImpl);

    expect(result).toEqual({
      available: true,
      reports: [
        { stixId: 'report--b', title: 'Report report--b', publishedAt: '2026-11-20T00:00:00.000Z', authorName: 'CERT-EU', citedThreats: [{ stixId: 'campaign--2', name: 'Cobalt Meridian' }] },
        { stixId: 'report--a', title: 'Report report--a', publishedAt: '2026-10-01T00:00:00.000Z', authorName: 'CERT-EU', citedThreats: [{ stixId: 'intrusion-set--1', name: 'Glass Lantern' }] },
      ],
    });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://opencti:8080/graphql');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer reader-token');
    expect(JSON.parse(String(init.body)).variables.id).toBe(ORGANIZATION);
  });

  it('should answer no report when the reader may not see the organization', async () => {
    const result = await readSupplierReports(CONNECTION, READER, ORGANIZATION, answering(200, { data: { stixCoreObject: null } }));

    expect(result).toEqual({ available: true, reports: [] });
  });

  it.each([
    ['a refused request', answering(500, {})],
    ['a GraphQL refusal', answering(200, { errors: [{ message: 'Forbidden' }], data: null })],
    ['an answer of another shape', answering(200, { data: { stixCoreObject: 'organization' } })],
    ['an unreachable OpenCTI', vi.fn(() => Promise.reject(new TypeError('fetch failed')))],
  ])('should say OpenCTI is unavailable on %s, never that no report names the organization', async (_case, fetchImpl) => {
    expect(await readSupplierReports(CONNECTION, READER, ORGANIZATION, fetchImpl)).toEqual({ available: false });
    expect(logWarn).toHaveBeenCalled();
  });

  it('should say OpenCTI is unavailable when the reader has no token for it, without asking it', async () => {
    const fetchImpl = answering(200, { data: { stixCoreObject: null } });
    const refused: ReaderAuthorization = () => Promise.reject(new ReaderTokenUnavailable('refused', 'user'));

    expect(await readSupplierReports(CONNECTION, refused, ORGANIZATION, fetchImpl)).toEqual({ available: false });
    expect(await readSupplierReports(CONNECTION, () => Promise.resolve(null), ORGANIZATION, fetchImpl)).toEqual({ available: false });
    expect(await readSupplierReports(undefined, READER, ORGANIZATION, fetchImpl)).toEqual({ available: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
