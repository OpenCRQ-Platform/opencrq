import { describe, expect, it } from 'vitest';
import type { ConnectorRow } from './connector-row-message';
import type { ObservationMessage } from './observation-message';
import { connectorRowMessage } from './connector-row-message';
import { parseObservationMessage } from './observation-message';

const observedAt = new Date('2026-12-01T10:00:00Z');
const ASSET_ID = '0193f2a0-0000-7000-8000-000000000001';
const none = { cveCode: null };

const base: ConnectorRow = {
  supportingAssetId: ASSET_ID,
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

const powerShell = { cveCode: null, technique: { externalId: 'T1059.001', name: 'PowerShell' } };

const accepted = (message: ObservationMessage) => expect(parseObservationMessage(message)).toHaveProperty('message');

describe('connectorRowMessage', () => {
  it('sends a tls-pqc check as an open expectation of its check code under the tls-pqc sub-source, failed when exposed and passed otherwise', () => {
    const failed = connectorRowMessage(check('no_tls13', true), none);
    expect(failed).toMatchObject({
      id: 'oaev-asset-7:tls-pqc:no_tls13:443',
      observedAt,
      asset: { assetId: ASSET_ID },
      kind: 'expectation',
      subSource: 'tls-pqc',
      subject: { code: 'tls13_supported', name: 'TLS 1.3 supported' },
      result: 'fail',
      status: 'open',
      scope: 'tls-pqc:oaev-asset-7:443',
    });
    expect(connectorRowMessage(check('weak_certificate', false), none)).toMatchObject({ subject: { code: 'certificate_not_weak' }, result: 'pass', status: 'open' });
    accepted(failed);
  });

  it('sends a technique expectation with the code its definition is filed under and what it tests', () => {
    const passed = connectorRowMessage(technique(false), powerShell);
    expect(passed).toMatchObject({
      kind: 'expectation',
      subject: { code: 'T1059.001:prevention:EDR', name: 'PowerShell' },
      tests: { techniques: ['T1059.001'], function: 'prevent', defenceFamily: 'EDR' },
      result: 'pass',
      status: 'open',
      scope: 'scenario-1',
    });
    expect(passed.subSource).toBeUndefined();
    expect(connectorRowMessage(technique(true), powerShell).result).toBe('fail');
    accepted(passed);
  });

  it('tells two tests of one technique apart by their expectation and platform types', () => {
    const edr = connectorRowMessage(technique(true), powerShell).subject.code;
    expect(connectorRowMessage({ ...technique(true), securityPlatformType: 'SIEM' }, powerShell).subject.code).not.toBe(edr);
    expect(connectorRowMessage({ ...technique(true), expectationType: 'detection' }, powerShell)).toMatchObject({ tests: { function: 'detect' } });
    expect(connectorRowMessage({ ...technique(true), expectationType: 'detection' }, powerShell).subject.code).not.toBe(edr);
  });

  it('sends the unrecognised tls-pqc line as a misconfiguration of the tls-pqc sub-source, which carries a subject', () => {
    const line = connectorRowMessage({ ...check('no_tls13', true), misconfigurationKind: 'unrecognised_line', sourceFindingId: 'oaev-asset-7:tls-pqc:unrecognised_line:' }, none);
    expect(line).toMatchObject({ kind: 'misconfiguration', subSource: 'tls-pqc', subject: { code: 'unrecognised_line' }, status: 'open' });
    expect(line.result).toBeUndefined();
    accepted(line);
  });

  it('keeps a CVE a vulnerability and a weakness a misconfiguration named by its detail, with no result', () => {
    expect(connectorRowMessage({ ...base, cveId: 'cve-uuid', isExposed: false }, { cveCode: 'CVE-2024-1234' }))
      .toMatchObject({ kind: 'vulnerability', subject: { code: 'CVE-2024-1234' }, status: 'fixed' });
    const weakness = connectorRowMessage({ ...base, misconfigurationCheck: 'openaev-weakness', misconfigurationKind: 'openaev_weakness', misconfigurationDetail: 'SMB signing' }, none);
    expect(weakness).toMatchObject({ kind: 'misconfiguration', subject: { name: 'SMB signing' }, status: 'open' });
    expect(weakness.result).toBeUndefined();
  });

  it('carries the row\'s simulation, link, severity, versions and CWE ids in the blocks of the message', () => {
    const message = connectorRowMessage({
      ...technique(true),
      sourceScenarioName: 'Ransomware PME',
      sourceSimulationId: 'sim-12',
      sourceInjectId: 'inj-91',
      sourceInjectorContractId: 'contract-55',
      externalReference: 'finding-3',
      reportedSeverity: 'High',
      reportedCweIds: ['CWE-327'],
      installedVersion: '3.0.7',
      fixedVersion: '3.0.13',
      fixAvailable: true,
      readsVersion: true,
    }, powerShell);

    expect(message).toMatchObject({
      provenance: { scenario: 'Ransomware PME', run: 'sim-12', inject: 'inj-91', injectorContract: 'contract-55', link: 'finding-3' },
      severity: { reported: 'High' },
      versions: { installed: '3.0.7', fixed: '3.0.13', fixAvailable: true, read: true },
      subject: { cwe: ['CWE-327'] },
    });
    accepted(message);
    expect(connectorRowMessage(technique(true), powerShell)).not.toHaveProperty('provenance');
  });

  it('cuts to the message bounds what a row holds past them, so no connector row is refused for its lengths', () => {
    const long = (length: number) => 'x'.repeat(length);
    const message = connectorRowMessage({
      ...technique(true),
      scope: long(3000),
      securityPlatformType: long(100),
      sourceScenarioName: long(3000),
      externalReference: long(3000),
      reportedSeverity: long(100),
      reportedCweIds: ['CWE-79', 'not a CWE', 'CWE-1234567890123456'],
      installedVersion: long(300),
      fixedVersion: long(300),
      software: Array.from({ length: 300 }, () => ({ vendor: long(600), name: long(600), version: long(600) })),
    }, { cveCode: null, technique: { externalId: 'T1059.001', name: long(600) } });

    accepted(message);
    expect(message).toMatchObject({ subject: { cwe: ['CWE-79'] } });
    accepted(connectorRowMessage({ ...base, misconfigurationCheck: 'openaev-weakness', misconfigurationKind: 'openaev_weakness', misconfigurationDetail: long(600) }, none));
  });
});
