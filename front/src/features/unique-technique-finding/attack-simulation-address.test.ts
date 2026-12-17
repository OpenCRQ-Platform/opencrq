import { describe, expect, it } from 'vitest';
import { attackSimulationHref } from './attack-simulation-address';

const TENANT = '/0199e2a0-0000-7000-8000-000000000001';

const at = (pathname: string, searchStr = '', hash = '') => ({ pathname, searchStr, hash });

describe('attackSimulationHref', () => {
  it('should send a technique address to the attack simulation one, keeping its tab, its search and its hash', () => {
    expect(attackSimulationHref(at(`${TENANT}/findings/technique/T1059.001/prevention/assets`, '?state=all', 'top')))
      .toBe(`${TENANT}/findings/attack_simulation/T1059.001/prevention/assets?state=all#top`);
  });

  it('should keep an organization segment', () => {
    expect(attackSimulationHref(at(`${TENANT}/org-1/findings/technique/T1059.001/detection`)))
      .toBe(`${TENANT}/org-1/findings/attack_simulation/T1059.001/detection`);
  });

  it('should leave any other address alone', () => {
    expect(attackSimulationHref(at(`${TENANT}/findings/attack_simulation/T1059.001/prevention/overview`))).toBeNull();
    expect(attackSimulationHref(at(`${TENANT}/findings/cve/CVE-2024-1/overview`))).toBeNull();
  });
});
