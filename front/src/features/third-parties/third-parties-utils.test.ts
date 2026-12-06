import { describe, expect, it } from 'vitest';
import { checkTally, distinctScenarioCount, failingEndpoints, formerThirdPartyAddress, longestSensitivityLifetime, openCaseCount, receivedPrimaryAssets, thirdPartySources } from './third-parties-utils';

const link = (primaryAssetId: string, roles: Array<'transmits' | 'stores'>) => ({
  primaryAssetId,
  primaryAssetName: `Asset ${primaryAssetId}`,
  sensitivityLifetimeYears: null,
  organizationId: 'scope',
  organizationName: 'Scope',
  roles,
});

describe('receivedPrimaryAssets', () => {
  it('should list a primary asset reached by two endpoints once, with the roles of both', () => {
    const received = receivedPrimaryAssets([
      { id: 'api', name: 'api', derivedName: null, dataLinks: [link('payroll', ['transmits'])] },
      { id: 'bucket', name: null, derivedName: 'bucket', dataLinks: [link('payroll', ['stores']), link('hr', ['stores'])] },
    ]);

    expect(received.map(({ id, roles, endpoints }) => ({ id, roles, endpoints: endpoints.map((endpoint) => endpoint.id) }))).toEqual([
      { id: 'payroll', roles: ['stores', 'transmits'], endpoints: ['api', 'bucket'] },
      { id: 'hr', roles: ['stores'], endpoints: ['bucket'] },
    ]);
  });

  it('should list nothing for endpoints carrying no primary asset\'s data', () => {
    expect(receivedPrimaryAssets([{ id: 'api', name: 'api', derivedName: null, dataLinks: [] }])).toEqual([]);
  });
});

describe('failingEndpoints', () => {
  const check = (counted: { verdict: 'passed' | 'failed', checkedAt: string } | null) => ({ checkName: 'tls-pqc', counted });

  it('should keep the endpoints whose counted verdict failed, with the date of that failure', () => {
    const failing = failingEndpoints([
      { id: 'failed', checks: [check({ verdict: 'failed', checkedAt: '2026-11-02' })] },
      { id: 'passed', checks: [check({ verdict: 'passed', checkedAt: '2026-11-02' })] },
      { id: 'only-skipped', checks: [check(null)] },
      { id: 'untested', checks: [] },
    ], 'tls-pqc');

    expect(failing.map(({ endpoint, failedAt }) => ({ id: endpoint.id, failedAt }))).toEqual([{ id: 'failed', failedAt: '2026-11-02' }]);
  });
});

describe('checkTally', () => {
  const check = (verdict: 'passed' | 'failed' | null) => ({ checkName: 'tls-pqc', counted: verdict === null ? null : { verdict } });

  it('should count the failed endpoints out of those with a counted verdict, leaving the untested and the only skipped out', () => {
    expect(checkTally([
      { checks: [check('failed')] },
      { checks: [check('passed')] },
      { checks: [check(null)] },
      { checks: [] },
      { checks: [{ checkName: 'other', counted: { verdict: 'failed' as const } }] },
    ], 'tls-pqc')).toEqual({ failed: 1, tested: 2 });
  });
});

describe('longestSensitivityLifetime', () => {
  it('should keep the longest lifetime set, and null when none is', () => {
    expect(longestSensitivityLifetime([{ sensitivityLifetimeYears: 8 }, { sensitivityLifetimeYears: null }, { sensitivityLifetimeYears: 25 }])).toBe(25);
    expect(longestSensitivityLifetime([{ sensitivityLifetimeYears: null }])).toBeNull();
    expect(longestSensitivityLifetime([])).toBeNull();
  });
});

describe('distinctScenarioCount', () => {
  it('should count a scenario measured by two controls once', () => {
    expect(distinctScenarioCount([{ id: 'a' }, { id: 'a' }, { id: 'b' }])).toBe(2);
  });
});

describe('thirdPartySources', () => {
  it('should name OpenAEV once the third party has an endpoint, OpenCTI once it is matched to an organization, XTM One once it holds a case', () => {
    expect(thirdPartySources(2, 'identity--1', 1)).toEqual(['openaev', 'opencti', 'xtmone']);
    expect(thirdPartySources(0, 'identity--1', 0)).toEqual(['opencti']);
    expect(thirdPartySources(1, null, 0)).toEqual(['openaev']);
    expect(thirdPartySources(0, null, 0)).toEqual([]);
  });
});

describe('openCaseCount', () => {
  it('should count the cases XTM One still works on, not the ones it closed', () => {
    const states = ['new', 'analyzing', 'waiting_decision', 'remediating', 'validating', 'mitigated_watching', 'resolved', 'accepted_risk'];

    expect(openCaseCount(states.map((state) => ({ state })))).toBe(5);
    expect(openCaseCount([])).toBe(0);
  });
});

describe('formerThirdPartyAddress', () => {
  it('should read the list, a third party and one of its tabs from a link to the former address', () => {
    expect(formerThirdPartyAddress(undefined)).toEqual({ thirdPartyId: null, tab: null });
    expect(formerThirdPartyAddress('')).toEqual({ thirdPartyId: null, tab: null });
    expect(formerThirdPartyAddress('tp-1')).toEqual({ thirdPartyId: 'tp-1', tab: null });
    expect(formerThirdPartyAddress('tp-1/')).toEqual({ thirdPartyId: 'tp-1', tab: null });
    expect(formerThirdPartyAddress('tp-1/received-data')).toEqual({ thirdPartyId: 'tp-1', tab: 'received-data' });
  });

  it('should open the third party itself on a tab it does not have', () => {
    expect(formerThirdPartyAddress('tp-1/history')).toEqual({ thirdPartyId: 'tp-1', tab: null });
  });
});
