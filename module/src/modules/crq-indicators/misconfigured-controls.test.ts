import { describe, expect, it } from 'vitest';
import type { MisconfigurableControl } from './misconfigured-controls';
import { withMisconfigurations } from './misconfigured-controls';
import { misconfigurationCountingOf } from './misconfiguration-counting';

const DIT: MisconfigurableControl = { controlId: 'dit', capabilityExternalId: 'DIT' };
const PKI: MisconfigurableControl = { controlId: 'pki', capabilityExternalId: 'PKI' };
const LAYER: MisconfigurableControl = { controlId: 'layer', capabilityExternalId: 'DIT-PQC' };

const MEASURED = new Set(['DIT-PQC']);

const ESTATE = [
  { categoryId: 'host' as const, assets: 40 },
  { categoryId: 'network_device' as const, assets: 10 },
  { categoryId: 'web_application' as const, assets: 50 },
];

describe('withMisconfigurations', () => {
  it('reads the misconfigured assets of the families the control protects as failed tests on all of them', () => {
    const [dit, pki] = withMisconfigurations([DIT, PKI], [
      { capabilityId: 'dit', categoryId: 'host', assets: 3 },
      { capabilityId: 'dit', categoryId: 'web_application', assets: 1 },
      { capabilityId: 'pki', categoryId: 'host', assets: 2 },
    ], ESTATE, MEASURED);
    expect(dit.misconfigured).toEqual({ rate: 0, hostsTested: 4, scopeHosts: 100 });
    expect(pki.misconfigured).toEqual({ rate: 0, hostsTested: 2, scopeHosts: 50 });
  });

  it('leaves a control alone when its misconfigured assets sit on families it does not protect', () => {
    const [pki] = withMisconfigurations([PKI], [{ capabilityId: 'pki', categoryId: 'web_application', assets: 5 }], ESTATE, MEASURED);
    expect(pki).toBe(PKI);
  });

  it('leaves a measured layer to its verdicts', () => {
    const [layer] = withMisconfigurations([LAYER], [{ capabilityId: 'layer', categoryId: 'host', assets: 5 }], ESTATE, MEASURED);
    expect(layer).toBe(LAYER);
  });

  it('leaves every control as it is with no misconfiguration counted', () => {
    expect(withMisconfigurations([DIT, PKI], [], ESTATE, MEASURED)).toEqual([DIT, PKI]);
  });
});

describe('misconfigurationCountingOf', () => {
  const target = (capabilityExternalId: string, capabilityName: string, measures: boolean) => ({ capabilityExternalId, capabilityName, measures });

  it('reads the control the definition measures first', () => {
    expect(misconfigurationCountingOf([target('DIT', 'Data in Transit Encryption', false), target('DIT-PQC', 'Post-quantum key exchange', true)]))
      .toEqual({ state: 'measured', capabilityExternalId: 'DIT-PQC', controlName: 'Post-quantum key exchange' });
  });

  it('reads a control the definition lowers without measuring it as having no share per asset', () => {
    expect(misconfigurationCountingOf([target('DIT', 'Data in Transit Encryption', false)])).toEqual({ state: 'not-measured', controlName: 'Data in Transit Encryption' });
  });

  it('reads a definition the mapping attaches to nothing as counting against nothing', () => {
    expect(misconfigurationCountingOf([])).toEqual({ state: 'no-rule' });
  });
});
