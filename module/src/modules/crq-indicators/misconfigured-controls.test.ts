import { describe, expect, it } from 'vitest';
import type { MisconfigurableControl } from './misconfigured-controls';
import { withMisconfigurations } from './misconfigured-controls';
import { misconfigurationCountingOf } from './misconfiguration-counting';

const TLS: MisconfigurableControl = { controlId: 'tls', capabilityExternalId: 'TLS' };
const PKI: MisconfigurableControl = { controlId: 'pki', capabilityExternalId: 'PKI' };
const LAYER: MisconfigurableControl = { controlId: 'layer', capabilityExternalId: 'TLS-PQC' };

const ESTATE = [
  { categoryId: 'host' as const, assets: 40 },
  { categoryId: 'network_device' as const, assets: 10 },
  { categoryId: 'web_application' as const, assets: 50 },
];

describe('withMisconfigurations', () => {
  it('reads the misconfigured assets of the families the control protects as failed tests on all of them', () => {
    const [tls, pki] = withMisconfigurations([TLS, PKI], [
      { capabilityId: 'tls', categoryId: 'host', assets: 3 },
      { capabilityId: 'tls', categoryId: 'network_device', assets: 1 },
      { capabilityId: 'pki', categoryId: 'host', assets: 2 },
    ], ESTATE);
    expect(tls.misconfigured).toEqual({ rate: 0, hostsTested: 4, scopeHosts: 50 });
    expect(pki.misconfigured).toEqual({ rate: 0, hostsTested: 2, scopeHosts: 50 });
  });

  it('leaves a control alone when its misconfigured assets sit on families it does not protect', () => {
    const [tls] = withMisconfigurations([TLS], [{ capabilityId: 'tls', categoryId: 'web_application', assets: 5 }], ESTATE);
    expect(tls).toBe(TLS);
  });

  it('leaves a measured layer to its verdicts', () => {
    const [layer] = withMisconfigurations([LAYER], [{ capabilityId: 'layer', categoryId: 'host', assets: 5 }], ESTATE);
    expect(layer).toBe(LAYER);
  });

  it('leaves every control as it is with no misconfiguration counted', () => {
    expect(withMisconfigurations([TLS, PKI], [], ESTATE)).toEqual([TLS, PKI]);
  });
});

describe('misconfigurationCountingOf', () => {
  const rule = (kind: 'no_hybrid_key_exchange' | 'legacy_protocol', capabilityExternalId: string, capabilityName: string) =>
    ({ check: 'tls-pqc' as const, kind, capabilityId: capabilityExternalId, capabilityExternalId, capabilityName });
  const rules = [rule('no_hybrid_key_exchange', 'TLS-PQC', 'Post-quantum key exchange'), rule('legacy_protocol', 'TLS', 'Internal Traffic Encryption')];

  it('reads the measured layer a kind counts against', () => {
    expect(misconfigurationCountingOf(rules, 'tls-pqc', 'no_hybrid_key_exchange'))
      .toEqual({ state: 'measured', capabilityExternalId: 'TLS-PQC', controlName: 'Post-quantum key exchange' });
  });

  it('reads a control no check measures as having no share per asset', () => {
    expect(misconfigurationCountingOf(rules, 'tls-pqc', 'legacy_protocol')).toEqual({ state: 'not-measured', controlName: 'Internal Traffic Encryption' });
  });

  it('reads a kind no rule attaches as counting against nothing', () => {
    expect(misconfigurationCountingOf(rules, 'tls-pqc', 'handshake_failed')).toEqual({ state: 'no-rule' });
  });
});
