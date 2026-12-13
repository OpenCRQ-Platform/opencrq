import { describe, expect, it } from 'vitest';
import type { ConnectorRow } from './connector-row-message';
import { connectorRowMessage } from './connector-row-message';
import { validateObservationMessage } from './observation-message';

const registration = { source: 'openaev' as const, namespaces: ['cve', 'openaev', 'tls-pqc'], defaultNamespace: 'cve' };
const observedAt = new Date('2026-12-01T10:00:00Z');

const base: ConnectorRow = {
  supportingAssetId: 'asset-1',
  sourceFindingId: 'id-1',
  evaluatedAt: observedAt,
  isExposed: true,
  scope: 'scope-1',
  cveId: null,
  mitreTechniqueId: null,
  expectationType: null,
};

const check = (kind: 'no_tls13' | 'weak_certificate', isExposed: boolean): ConnectorRow => ({
  ...base,
  sourceFindingId: `oaev-asset-7:tls-pqc:${kind}:443`,
  scope: 'tls-pqc:oaev-asset-7:443',
  misconfigurationCheck: 'tls-pqc',
  misconfigurationKind: kind,
  isExposed,
});

const technique = (isExposed: boolean): ConnectorRow => ({
  ...base,
  sourceFindingId: 'oaev-asset-7:T1059.001:prevention:EDR:scenario-1',
  scope: 'scenario-1',
  mitreTechniqueId: 'technique-uuid',
  expectationType: 'prevention',
  securityPlatformType: 'EDR',
  isExposed,
});

describe('connectorRowMessage', () => {
  it('sends a tls-pqc check as an open expectation of its check code, failed when exposed and passed otherwise', () => {
    const failed = connectorRowMessage(check('no_tls13', true), registration, null);
    expect(failed).toMatchObject({
      id: 'oaev-asset-7:tls-pqc:no_tls13:443',
      observedAt,
      asset: { assetId: 'asset-1' },
      kind: 'expectation',
      subject: { namespace: 'tls-pqc', code: 'tls13_supported' },
      result: 'fail',
      status: 'open',
      scope: 'tls-pqc:oaev-asset-7:443',
    });
    expect(connectorRowMessage(check('weak_certificate', false), registration, null)).toMatchObject({ subject: { code: 'certificate_not_weak' }, result: 'pass', status: 'open' });
    expect(validateObservationMessage(failed, registration)).toBeNull();
  });

  it('sends a technique expectation as an open openaev expectation, failed when exposed and passed otherwise', () => {
    const passed = connectorRowMessage(technique(false), registration, null);
    expect(passed).toMatchObject({ kind: 'expectation', subject: { namespace: 'openaev' }, result: 'pass', status: 'open', scope: 'scenario-1' });
    expect(connectorRowMessage(technique(true), registration, null).result).toBe('fail');
    expect(validateObservationMessage(passed, registration)).toBeNull();
  });

  it('tells two tests of one technique apart by their expectation and platform types', () => {
    const edr = connectorRowMessage(technique(true), registration, null).subject.code;
    expect(connectorRowMessage({ ...technique(true), securityPlatformType: 'SIEM' }, registration, null).subject.code).not.toBe(edr);
    expect(connectorRowMessage({ ...technique(true), expectationType: 'detection' }, registration, null).subject.code).not.toBe(edr);
  });

  it('sends the unrecognised tls-pqc line as a misconfiguration of the tls-pqc namespace, which carries a subject', () => {
    const line = connectorRowMessage({ ...check('no_tls13', true), misconfigurationKind: 'unrecognised_line', sourceFindingId: 'oaev-asset-7:tls-pqc:unrecognised_line:' }, registration, null);
    expect(line).toMatchObject({ kind: 'misconfiguration', subject: { namespace: 'tls-pqc', code: 'unrecognised_line' }, status: 'open' });
    expect(line.result).toBeUndefined();
    expect(validateObservationMessage(line, registration)).toBeNull();
  });

  it('keeps a CVE a vulnerability and a weakness a misconfiguration named by its detail, with no result', () => {
    expect(connectorRowMessage({ ...base, cveId: 'cve-uuid', isExposed: false }, registration, 'CVE-2024-1234'))
      .toMatchObject({ kind: 'vulnerability', subject: { namespace: 'cve', code: 'CVE-2024-1234' }, status: 'fixed' });
    const weakness = connectorRowMessage({ ...base, misconfigurationCheck: 'openaev-weakness', misconfigurationKind: 'openaev_weakness', misconfigurationDetail: 'SMB signing' }, registration, null);
    expect(weakness).toMatchObject({ kind: 'misconfiguration', subject: { namespace: 'openaev', name: 'SMB signing' }, status: 'open' });
    expect(weakness.result).toBeUndefined();
  });
});
