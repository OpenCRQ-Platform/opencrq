import { describe, expect, it } from 'vitest';
import type { ObservationMessage } from './observation-message';
import { isClosingStatus, parseObservationMessage, tallyUnapplied } from './observation-message';
import { pushedDefinitionNamespace, pushedWeaknessNamespace, XTM_ONE_REGISTRATION } from './finding-source-registration';

const vulnerability: ObservationMessage = {
  version: '1.0',
  id: 'device-1:CVE-2024-38063',
  observedAt: new Date('2026-12-01T00:00:00Z'),
  asset: { sourceAssetId: 'device-1' },
  kind: 'vulnerability',
  subject: { code: 'CVE-2024-38063' },
  status: 'open',
};

const expectation: ObservationMessage = {
  ...vulnerability,
  id: 'asset-1:T1059.001:prevention',
  kind: 'expectation',
  subject: { code: 'T1059.001:prevention:EDR', name: 'PowerShell' },
  tests: { techniques: ['T1059.001'], function: 'prevent', defenceFamily: 'EDR' },
  result: 'fail',
};

/** Every field the contract names, as the issue's example sends them. */
const everyField = {
  version: '1.0',
  id: 'oaev-asset-7:tls-pqc:hybrid_key_exchange:8443',
  observedAt: '2026-12-10T21:44:00Z',
  status: 'open',
  asset: { sourceAssetId: 'oaev-asset-7', hints: { hostname: 'pay-gw-01', fqdn: 'pay-gw-01.acme.example', cloudId: null } },
  kind: 'expectation',
  subSource: 'tls-pqc',
  subject: { code: 'hybrid_key_exchange', name: 'Hybrid key exchange', description: 'The endpoint negotiates a hybrid post-quantum key exchange.', cwe: ['CWE-327'] },
  result: 'fail',
  tests: { techniques: ['T1059.001'], function: 'prevent', defenceFamily: 'EDR' },
  effects: {
    controls: [{ id: 'DIT-PQC', techniques: [{ id: 'T1040', function: 'renders_unusable' }], measures: { reach: 0.8 } }],
    techniques: [{ id: 'T1190' }],
  },
  scope: 'oaev-asset-7:8443',
  location: { port: 8443, protocol: 'tcp', path: null, url: null },
  provenance: { scenario: 'Ransomware PME', inject: 'inj-91', injectorContract: 'contract-55', run: 'sim-12', product: 'OpenAEV', link: 'https://openaev.example/' },
  severity: { level: 'high', reported: 'High', cvss: 7.5 },
  software: [{ vendor: 'openssl', name: 'openssl', version: '3.0.7' }],
  versions: { installed: '3.0.7', fixed: '3.0.13', fixAvailable: true, read: true },
  evidence: 'Server hello offered X25519 only.',
  remediation: 'Enable X25519MLKEM768.',
  tags: ['pci'],
};

const refusal = (input: unknown) => {
  const parsed = parseObservationMessage(input);
  return 'refusal' in parsed ? parsed.refusal : null;
};

describe('parseObservationMessage', () => {
  it('accepts a vulnerability, a misconfiguration and an expectation that follow the rules', () => {
    expect(refusal(vulnerability)).toBeNull();
    expect(refusal({ ...vulnerability, kind: 'misconfiguration', subject: { name: 'SMB signing not required' } })).toBeNull();
    expect(refusal(expectation)).toBeNull();
  });

  it('accepts a message carrying every field of the contract, its date read from its text', () => {
    const parsed = parseObservationMessage(everyField);

    expect(parsed).toMatchObject({ message: { observedAt: new Date('2026-12-10T21:44:00Z'), effects: { controls: [{ id: 'DIT-PQC' }] } } });
  });

  it('opens a message that sends no status, and gives a software no vendor when it names none', () => {
    const { status: _status, ...withoutStatus } = vulnerability;
    const parsed = parseObservationMessage({ ...withoutStatus, software: [{ name: 'openssl', version: '3.0.7' }] });

    expect(parsed).toMatchObject({ message: { status: 'open', software: [{ vendor: null, name: 'openssl', version: '3.0.7' }] } });
  });

  it('refuses as an invalid message an unknown field at any level, and every field the message no longer has', () => {
    for (const field of ['namespace', 'pushedSource', 'readsVersion', 'externalReference', 'sourceInjectorContractId', 'reportedSeverity', 'reportedCweIds', 'installedVersion', 'fixedVersion', 'fixAvailable', 'reason']) {
      expect(refusal({ ...vulnerability, [field]: 'x' }), field).toBe('invalid_message');
    }
    expect(refusal({ ...vulnerability, subject: { code: 'CVE-2024-38063', namespace: 'cve' } })).toBe('invalid_message');
    expect(refusal({ ...expectation, tests: { ...expectation.tests, platform: 'EDR' } })).toBe('invalid_message');
    expect(refusal({ ...everyField, provenance: { ...everyField.provenance, simulation: 'sim-12' } })).toBe('invalid_message');
  });

  it('refuses as an invalid message a value out of its type or its closed list', () => {
    expect(refusal({ ...vulnerability, kind: 'weakness' })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, subSource: 'GitHub' })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, asset: { assetId: 'not-a-uuid' } })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, observedAt: 'yesterday' })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, severity: { level: 'severe' } })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, subject: { code: 'CVE-2024-38063', cwe: ['327'] } })).toBe('invalid_message');
    expect(refusal({ ...expectation, tests: { techniques: ['PowerShell'] } })).toBe('invalid_message');
    expect(refusal({ ...everyField, effects: { controls: [{ id: 'DIT-PQC', measures: { reach: 1.5 } }] } })).toBe('invalid_message');
  });

  it('refuses a version it does not know', () => {
    expect(refusal({ ...vulnerability, version: '2.0' })).toBe('unknown_version');
  });

  it('refuses a result on a defect and an expectation without one', () => {
    expect(refusal({ ...vulnerability, result: 'fail' })).toBe('result_not_allowed');
    expect(refusal({ ...expectation, result: null })).toBe('result_missing');
  });

  it('refuses a status its kind does not allow', () => {
    for (const status of ['fixed', 'withdrawn', 'not_reported'] as const) {
      expect(refusal({ ...expectation, status })).toBe('status_not_allowed');
    }
    expect(refusal({ ...vulnerability, status: 'retired' })).toBe('status_not_allowed');
  });

  it('refuses a subject with neither a code nor a name, and a vulnerability that names no CVE', () => {
    expect(refusal({ ...vulnerability, kind: 'misconfiguration', subject: { code: ' ', name: null } })).toBe('subject_missing');
    expect(refusal({ ...vulnerability, subject: { code: 'GHSA-jfh8-c2jp-5v3q' } })).toBe('subject_not_cve');
  });

  it('refuses a port out of range and a path or url beyond its length', () => {
    expect(refusal({ ...vulnerability, location: { port: 0 } })).toBe('location_invalid');
    expect(refusal({ ...vulnerability, location: { port: 65_536 } })).toBe('location_invalid');
    expect(refusal({ ...vulnerability, location: { url: 'x'.repeat(2049) } })).toBe('location_invalid');
    expect(refusal({ ...vulnerability, location: { port: 443, protocol: 'tcp', path: '/', url: 'https://a' } })).toBeNull();
  });
});

describe('isClosingStatus', () => {
  it('reads every status but open as a closing', () => {
    expect(isClosingStatus('open')).toBe(false);
    expect((['fixed', 'withdrawn', 'not_reported', 'retired'] as const).every((status) => isClosingStatus(status))).toBe(true);
  });
});

describe('pushedWeaknessNamespace', () => {
  it('files a weakness under the provider XTM One declares', () => {
    expect(pushedWeaknessNamespace('github', XTM_ONE_REGISTRATION)).toBe('github');
    expect(pushedWeaknessNamespace(' GitHub ', XTM_ONE_REGISTRATION)).toBe('github');
  });

  it('files an undeclared or reserved provider under the default namespace', () => {
    expect(pushedWeaknessNamespace('codeql', XTM_ONE_REGISTRATION)).toBe('xtm-one');
    expect(pushedWeaknessNamespace('openaev', { ...XTM_ONE_REGISTRATION, namespaces: [...XTM_ONE_REGISTRATION.namespaces, 'openaev'] })).toBe('xtm-one');
  });

  it('reads a pushed definition namespace from the sub-source, and none for a vulnerability', () => {
    expect(pushedDefinitionNamespace({ kind: 'misconfiguration', subSource: 'github' }, XTM_ONE_REGISTRATION)).toBe('github');
    expect(pushedDefinitionNamespace({ kind: 'misconfiguration' }, XTM_ONE_REGISTRATION)).toBe('xtm-one');
    expect(pushedDefinitionNamespace({ kind: 'vulnerability', subSource: 'github' }, XTM_ONE_REGISTRATION)).toBeNull();
  });
});

describe('tallyUnapplied', () => {
  it('counts what was not accepted by outcome and reason, across calls', () => {
    const tally = tallyUnapplied(new Map(), [
      { answer: { outcome: 'accepted' } },
      { answer: { outcome: 'refused', reason: 'subject_missing' } },
      { answer: { outcome: 'refused', reason: 'subject_missing' } },
    ]);
    tallyUnapplied(tally, [{ answer: { outcome: 'asset_unknown' } }, { answer: { outcome: 'ignored', reason: 'older' } }]);

    expect(Object.fromEntries(tally)).toEqual({ 'refused:subject_missing': 2, 'asset_unknown': 1, 'ignored:older': 1 });
  });
});
