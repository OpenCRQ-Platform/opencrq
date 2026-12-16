import { describe, expect, it } from 'vitest';
import { checkVerdictTestLink, injectHasFindingsTab, openaevLink } from './openaev-link-utils';

const BASE = 'https://openaev.example.com';
const TENANT = '2cffad3a-0001-4078-b0e2-ef74274022c3';

describe('openaevLink', () => {
  it('opens an endpoint on its own page, in the OpenAEV tenant it came from', () => {
    expect(openaevLink(BASE, TENANT, { kind: 'endpoint', assetId: 'asset-1' }))
      .toBe(`${BASE}/${TENANT}/admin/assets/endpoints/asset-1`);
  });

  it('opens any other asset kind on the generic asset page, in the OpenAEV tenant it came from', () => {
    expect(openaevLink(BASE, TENANT, { kind: 'asset', assetId: 'repo-1' }))
      .toBe(`${BASE}/${TENANT}/admin/assets/repo-1`);
  });

  it('opens an inject outside any simulation as an atomic testing, on its findings', () => {
    expect(openaevLink(BASE, TENANT, { kind: 'inject', injectId: 'inject-1', simulationId: null, findingsTab: true }))
      .toBe(`${BASE}/${TENANT}/admin/atomic_testings/inject-1/findings`);
  });

  it('opens an inject of a simulation within that simulation, on its findings', () => {
    expect(openaevLink(BASE, TENANT, { kind: 'inject', injectId: 'inject-1', simulationId: 'simulation-1', findingsTab: true }))
      .toBe(`${BASE}/${TENANT}/admin/simulations/simulation-1/injects/inject-1/findings`);
  });

  it('opens an inject with no Findings tab on its own page, as an atomic testing and within its simulation', () => {
    expect(openaevLink(BASE, TENANT, { kind: 'inject', injectId: 'inject-1', simulationId: null, findingsTab: false }))
      .toBe(`${BASE}/${TENANT}/admin/atomic_testings/inject-1`);
    expect(openaevLink(BASE, TENANT, { kind: 'inject', injectId: 'inject-1', simulationId: 'simulation-1', findingsTab: false }))
      .toBe(`${BASE}/${TENANT}/admin/simulations/simulation-1/injects/inject-1`);
  });

  it('opens a finding in the findings list, with that finding open', () => {
    expect(openaevLink(BASE, TENANT, { kind: 'finding', findingId: 'finding-1' }))
      .toBe(`${BASE}/${TENANT}/admin/findings?open=finding-1`);
  });

  it('keeps the scenario and simulation pages', () => {
    expect(openaevLink(BASE, TENANT, { kind: 'scenario', scenarioId: 'scenario-1' })).toBe(`${BASE}/${TENANT}/admin/scenarios/scenario-1`);
    expect(openaevLink(BASE, TENANT, { kind: 'simulation', simulationId: 'simulation-1' })).toBe(`${BASE}/${TENANT}/admin/simulations/simulation-1`);
  });

  it('keeps the base path an OpenAEV is served under, with or without a trailing slash', () => {
    expect(openaevLink('https://xtm.example.com/openaev/', TENANT, { kind: 'scenario', scenarioId: 'scenario-1' }))
      .toBe(`https://xtm.example.com/openaev/${TENANT}/admin/scenarios/scenario-1`);
    expect(openaevLink('https://xtm.example.com/openaev', TENANT, { kind: 'scenario', scenarioId: 'scenario-1' }))
      .toBe(`https://xtm.example.com/openaev/${TENANT}/admin/scenarios/scenario-1`);
  });

  it('leaves the tenant out when it is not known, which OpenAEV opens in the reader\'s own tenant', () => {
    expect(openaevLink(BASE, null, { kind: 'scenario', scenarioId: 'scenario-1' })).toBe(`${BASE}/admin/scenarios/scenario-1`);
  });

  it('builds nothing without a usable OpenAEV URL', () => {
    expect(openaevLink(null, TENANT, { kind: 'scenario', scenarioId: 'scenario-1' })).toBeNull();
    expect(openaevLink('  ', TENANT, { kind: 'scenario', scenarioId: 'scenario-1' })).toBeNull();
    expect(openaevLink('::not-a-url::', TENANT, { kind: 'scenario', scenarioId: 'scenario-1' })).toBeNull();
  });
});

describe('checkVerdictTestLink', () => {
  const verdict = {
    injectId: 'inject-1',
    simulationId: null,
    openaevAssetId: 'asset-1',
    openaevTenantId: TENANT,
    openaevAssetIsEndpoint: true,
    injectGone: false,
  };

  it('opens the page of the test that produced the verdict, which has no Findings tab', () => {
    expect(checkVerdictTestLink(BASE, verdict)).toBe(`${BASE}/${TENANT}/admin/atomic_testings/inject-1`);
    expect(checkVerdictTestLink(BASE, { ...verdict, simulationId: 'simulation-1' }))
      .toBe(`${BASE}/${TENANT}/admin/simulations/simulation-1/injects/inject-1`);
  });

  it('opens the asset once the test is gone', () => {
    expect(checkVerdictTestLink(BASE, { ...verdict, injectGone: true })).toBe(`${BASE}/${TENANT}/admin/assets/endpoints/asset-1`);
  });

  it('builds nothing once the test is gone and the asset has no page of its own', () => {
    expect(checkVerdictTestLink(BASE, { ...verdict, injectGone: true, openaevAssetIsEndpoint: false })).toBeNull();
  });
});

describe('injectHasFindingsTab', () => {
  it('gives the post-quantum TLS check\'s inject no Findings tab, and every other one its tab', () => {
    expect(injectHasFindingsTab('tls-pqc')).toBe(false);
    expect(injectHasFindingsTab(null)).toBe(true);
    expect(injectHasFindingsTab('scanner')).toBe(true);
  });
});
