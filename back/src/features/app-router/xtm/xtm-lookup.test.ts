import { describe, expect, it, vi } from 'vitest';
import type { XtmLookupExposure, XtmLookupReader } from './xtm-lookup';
import { exposureFacts, lookupXtmObjects, resolveLookupFactsOrigin } from './xtm-lookup';

const STIX = 'intrusion-set--11111111-1111-1111-1111-111111111111';
const PUSHED = 'xtm_one:defender:e330d489-026c-4a1b-9c2d-3e4f5a6b7c8d';
const BASE = { baseUrl: 'https://crq.example.com/', tenantId: 'tenant-1', withFacts: true };

const reader = (overrides: Partial<XtmLookupReader> = {}): XtmLookupReader => ({
  threatsByStixIds: vi.fn(() => Promise.resolve([{ id: 'th-1', stixId: STIX, name: 'APT Test', entityType: 'intrusion-set' }])),
  cvesByCveIds: vi.fn(() => Promise.resolve([{ id: 'cve-row-1', cveId: 'CVE-2024-1234' }])),
  assetsByHostnames: vi.fn(() => Promise.resolve([
    { id: 'as-1', name: 'Web 01', hostname: 'web01.corp' },
    { id: 'as-1', name: 'Web 01', hostname: 'web01.corp' },
    { id: 'as-2', name: null, hostname: 'db01.corp' },
  ])),
  pushedFindings: vi.fn(() => Promise.resolve([
    { sourceFindingId: PUSHED, assetEvidenceId: 'ev-1' },
    { sourceFindingId: PUSHED, assetEvidenceId: 'ev-1' },
  ])),
  exposure: vi.fn(() => Promise.resolve(new Map<string, XtmLookupExposure>())),
  ...overrides,
});

describe('lookupXtmObjects', () => {
  it('answers a threat by its STIX id with its OpenCRQ page', async () => {
    const r = reader();
    const out = await lookupXtmObjects({ ...BASE, kind: 'THREAT', keys: [STIX.toUpperCase()] }, r);
    expect(r.threatsByStixIds).toHaveBeenCalledWith([STIX]);
    expect(out).toEqual([{
      object_key: STIX,
      object_id: 'th-1',
      object_type: 'intrusion-set',
      object_name: 'APT Test',
      object_url: 'https://crq.example.com/tenant-1/threat-center/threats/th-1',
      object_facts: [],
    }]);
  });

  it('answers a vulnerability by its CVE id, upper-cased', async () => {
    const r = reader();
    const out = await lookupXtmObjects({ ...BASE, kind: 'VULNERABILITY', keys: ['cve-2024-1234', 'not-a-cve'] }, r);
    expect(r.cvesByCveIds).toHaveBeenCalledWith(['CVE-2024-1234']);
    expect(out.map((o) => [o.object_key, o.object_url])).toEqual([
      ['CVE-2024-1234', 'https://crq.example.com/tenant-1/findings/cve/CVE-2024-1234'],
    ]);
  });

  it('answers an asset once per hostname, named by its hostname when it has no name', async () => {
    const out = await lookupXtmObjects({ ...BASE, kind: 'ASSET', keys: ['WEB01.corp', 'db01.corp'] }, reader());
    expect(out.map((o) => [o.object_key, o.object_id, o.object_name])).toEqual([
      ['web01.corp', 'as-1', 'Web 01'],
      ['db01.corp', 'as-2', 'db01.corp'],
    ]);
  });

  it('reads nothing when no key can match', async () => {
    const r = reader();
    expect(await lookupXtmObjects({ ...BASE, kind: 'THREAT', keys: ['APT28', ''] }, r)).toEqual([]);
    expect(r.threatsByStixIds).not.toHaveBeenCalled();
  });

  it('carries the exposure of each object found, read once per call by OpenCRQ id', async () => {
    const r = reader({
      exposure: vi.fn(() => Promise.resolve(new Map<string, XtmLookupExposure>([
        ['cve-row-1', { scenarioCount: 2, aleMean: 1_250_000.4, aleReductionMean: 300_000.6 }],
      ]))),
    });
    const out = await lookupXtmObjects({ ...BASE, kind: 'VULNERABILITY', keys: ['CVE-2024-1234'] }, r);
    expect(r.exposure).toHaveBeenCalledWith('VULNERABILITY', ['cve-row-1']);
    expect(out[0].object_facts).toEqual([
      { key: 'risk_scenarios', value: '2' },
      { key: 'annual_loss', value: '1250000' },
      { key: 'fix_value', value: '300001' },
    ]);
  });

  it('reads the exposure of a duplicated asset once', async () => {
    const r = reader();
    await lookupXtmObjects({ ...BASE, kind: 'ASSET', keys: ['web01.corp', 'db01.corp'] }, r);
    expect(r.exposure).toHaveBeenCalledWith('ASSET', ['as-1', 'as-2']);
  });

  it('reads no exposure when nothing matched', async () => {
    const r = reader({ threatsByStixIds: () => Promise.resolve([]) });
    expect(await lookupXtmObjects({ ...BASE, kind: 'THREAT', keys: [STIX] }, r)).toEqual([]);
    expect(r.exposure).not.toHaveBeenCalled();
  });

  it('gives a caller without facts the link only, and reads no exposure for it', async () => {
    const r = reader({
      exposure: vi.fn(() => Promise.resolve(new Map<string, XtmLookupExposure>([
        ['cve-row-1', { scenarioCount: 2, aleMean: 1_250_000, aleReductionMean: 300_000 }],
      ]))),
    });
    const out = await lookupXtmObjects({ ...BASE, withFacts: false, kind: 'VULNERABILITY', keys: ['CVE-2024-1234'] }, r);
    expect(r.exposure).not.toHaveBeenCalled();
    expect(out).toEqual([{
      object_key: 'CVE-2024-1234',
      object_id: 'CVE-2024-1234',
      object_type: 'vulnerability',
      object_name: 'CVE-2024-1234',
      object_url: 'https://crq.example.com/tenant-1/findings/cve/CVE-2024-1234',
      object_facts: [],
    }]);
  });

  it('leaves an unpriced figure out instead of writing a zero', () => {
    expect(exposureFacts(undefined)).toEqual([]);
    expect(exposureFacts({ scenarioCount: 0, aleMean: null, aleReductionMean: null })).toEqual([]);
    expect(exposureFacts({ scenarioCount: 3, aleMean: null, aleReductionMean: null })).toEqual([{ key: 'risk_scenarios', value: '3' }]);
  });

  it('answers a finding XTM One pushed with its OpenCRQ finding page, links only (opencrq #930)', async () => {
    const r = reader();
    const out = await lookupXtmObjects({ ...BASE, kind: 'FINDING', keys: [PUSHED.toUpperCase(), 'xtm_one:defender:not-a-uuid', 'defender-1234'] }, r);
    expect(r.pushedFindings).toHaveBeenCalledWith([PUSHED]);
    expect(r.exposure).not.toHaveBeenCalled();
    expect(out).toEqual([{
      object_key: PUSHED,
      object_id: 'ev-1',
      object_type: 'finding',
      object_name: null,
      object_url: 'https://crq.example.com/tenant-1/findings/ev-1/overview',
      object_facts: [],
    }]);
  });

  it('reads no pushed finding when no key is an XTM One finding key', async () => {
    const r = reader();
    expect(await lookupXtmObjects({ ...BASE, kind: 'FINDING', keys: ['CVE-2024-1234', 'web01.corp'] }, r)).toEqual([]);
    expect(r.pushedFindings).not.toHaveBeenCalled();
  });

  it('keeps a pushed finding key whose source carries a dot, as XTM One names sources ([a-z0-9_.-])', async () => {
    const r = reader();
    const dotted = 'xtm_one:aikido.dev:e330d489-026c-4a1b-9c2d-3e4f5a6b7c8d';
    await lookupXtmObjects({ ...BASE, kind: 'FINDING', keys: [dotted] }, r);
    expect(r.pushedFindings).toHaveBeenCalledWith([dotted]);
  });

  it('encodes the tenant and the object id in the URL', async () => {
    const out = await lookupXtmObjects({ baseUrl: 'https://crq.example.com', tenantId: 'a/b', withFacts: true, kind: 'ASSET', keys: ['h'] }, reader({
      assetsByHostnames: () => Promise.resolve([{ id: 'x y', name: 'n', hostname: 'h' }]),
    }));
    expect(out[0].object_url).toBe('https://crq.example.com/a%2Fb/assets/x%20y');
  });
});

describe('resolveLookupFactsOrigin', () => {
  const SA = { type: 'connector' as const, serviceAccountId: 'sa-1', tenantId: 'tenant-1' };
  const TOKEN = 'h.p.s';
  const deps = (overrides: Partial<Parameters<typeof resolveLookupFactsOrigin>[2]> = {}) => ({
    authenticate: vi.fn((token: string) => Promise.resolve(token === TOKEN ? { user: { id: 'u-member' } } : null)),
    reachesTenant: vi.fn((userId: string, tenantId: string) => Promise.resolve(userId === 'u-member' && tenantId === 'tenant-1')),
    ...overrides,
  });

  it('reads for the person of a session or an XTM One bearer, as before', async () => {
    const d = deps();
    expect(await resolveLookupFactsOrigin({ type: 'client', userId: 'u-1', tenantId: 'tenant-1' }, undefined, d))
      .toEqual({ type: 'client', userId: 'u-1', tenantId: 'tenant-1' });
    expect(d.authenticate).not.toHaveBeenCalled();
  });

  it('gives a service account without a user token the links only (opencrq #26)', async () => {
    const d = deps();
    expect(await resolveLookupFactsOrigin(SA, undefined, d)).toBeNull();
    expect(await resolveLookupFactsOrigin(SA, 'not-a-jwt', d)).toBeNull();
    expect(d.authenticate).not.toHaveBeenCalled();
  });

  it('reads as the person XTM One signed the forwarded token for, in the service account tenant', async () => {
    const d = deps();
    expect(await resolveLookupFactsOrigin(SA, TOKEN, d)).toEqual({ type: 'client', userId: 'u-member', tenantId: 'tenant-1' });
    expect(d.reachesTenant).toHaveBeenCalledWith('u-member', 'tenant-1');
  });

  it('gives links only for a token that does not verify or names no known account', async () => {
    // authenticate answers null for a bad signature, a foreign issuer, a wrong audience, an expired
    // token and an unknown subject (xtm-one-auth.test.ts covers each).
    const d = deps();
    expect(await resolveLookupFactsOrigin(SA, 'x.y.z', d)).toBeNull();
    expect(d.reachesTenant).not.toHaveBeenCalled();
  });

  it('gives links only to a known person who does not reach the service account tenant', async () => {
    const d = deps({ authenticate: vi.fn(() => Promise.resolve({ user: { id: 'u-outsider' } })) });
    expect(await resolveLookupFactsOrigin(SA, TOKEN, d)).toBeNull();
    expect(d.reachesTenant).toHaveBeenCalledWith('u-outsider', 'tenant-1');
  });
});
