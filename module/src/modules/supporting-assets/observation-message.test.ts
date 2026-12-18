import { describe, expect, it } from 'vitest';
import type { ObservationMessage } from './observation-message';
import { isClosingStatus, parseObservationMessage, tallyUnapplied } from './observation-message';

const vulnerability: ObservationMessage = {
  version: '1.0',
  id: 'device-1:CVE-2024-38063',
  observedAt: new Date('2026-12-01T00:00:00Z'),
  asset: { sourceAssetId: 'device-1' },
  kind: 'vulnerability',
  subject: { code: 'CVE-2024-38063' },
  status: 'open',
};

const attack: ObservationMessage = {
  ...vulnerability,
  id: 'asset-1:T1059.001:prevention',
  kind: 'attack_simulation',
  test: { control: 'EDR', function: 'prevent', technique: 'T1059.001' },
  result: 'fail',
};

const everyField = {
  version: '1.0',
  id: 'oaev-asset-7:tls-pqc:hybrid_key_exchange:8443',
  observedAt: '2026-12-10T21:44:00Z',
  status: 'open',
  asset: { sourceAssetId: 'oaev-asset-7', hints: { hostname: 'pay-gw-01', fqdn: 'pay-gw-01.acme.example', cloudId: null } },
  kind: 'attack_simulation',
  subSource: 'tls-pqc',
  subject: { code: 'hybrid_key_exchange', name: 'Hybrid key exchange', description: 'The endpoint negotiates a hybrid post-quantum key exchange.', cwe: ['CWE-327'] },
  result: 'fail',
  test: { control: 'EDR', function: 'prevent', technique: 'T1059.001' },
  effects: {
    controls: [{ id: 'DIT-PQC', measures: { reach: 0.8 } }],
    degrades: [{ control: 'DIT-PQC', function: 'renders_unusable', technique: 'T1040' }],
    techniques: [{ id: 'T1190', role: 'exploitation' }],
  },
  scope: 'oaev-asset-7:8443',
  metadata: [{ label: 'Port', value: 8443, type: 'number' }, { label: 'Protocol', value: 'tcp', type: 'text' }],
  provenance: { campaign: { id: 'scn-7', name: 'Ransomware PME' }, link: 'https://openaev.example/' },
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
  it('accepts a vulnerability, a misconfiguration, an attack simulation and a compliance check that follow the rules', () => {
    expect(refusal(vulnerability)).toBeNull();
    expect(refusal({ ...vulnerability, kind: 'misconfiguration', subject: { name: 'SMB signing not required' } })).toBeNull();
    expect(refusal(attack)).toBeNull();
    expect(refusal({ ...attack, kind: 'compliance_check', test: undefined, subject: { code: 'tls13_supported', name: 'TLS 1.3 supported' } })).toBeNull();
  });

  it('takes what a compliance check checks and the standards it covers, and refuses them on any other kind', () => {
    const check = { ...vulnerability, kind: 'compliance_check', result: 'pass', subject: { name: 'TLS 1.3 supported' } };
    const compliance = { controls: [{ control: 'DIT-PQC', reach: 0.8 }, { control: 'DIT' }], standards: [{ name: 'CIS', id: '9.1.1', version: '1.0.0' }, { name: 'STIG', id: 'V-63399' }] };

    expect(refusal({ ...check, compliance })).toBeNull();
    expect(refusal({ ...check, compliance: { controls: [{ control: 'DIT-PQC', reach: 1.2 }] } })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, compliance })).toBe('invalid_message');
    expect(refusal({ ...attack, compliance })).toBe('invalid_message');
  });

  it('refuses a compliance check named by its code alone: its name is what it is recognised by', () => {
    const check = { ...vulnerability, kind: 'compliance_check', result: 'pass' };

    expect(refusal({ ...check, subject: { code: 'tls13_supported' } })).toBe('subject_missing');
    expect(refusal({ ...check, subject: { code: 'tls13_supported', name: '  ' } })).toBe('subject_missing');
    expect(refusal({ ...check, subject: { name: 'TLS 1.3 supported' } })).toBeNull();
  });

  it('files an expectation as an attack simulation when it says what it tests, and as a compliance check otherwise', () => {
    const kindOf = (message: unknown) => {
      const parsed = parseObservationMessage(message);
      return 'message' in parsed ? parsed.message.kind : parsed.refusal;
    };

    expect(kindOf({ ...attack, kind: 'expectation' })).toBe('attack_simulation');
    expect(kindOf({ ...attack, kind: 'expectation', test: { function: 'detect' } })).toBe('tests_contradict_kind');
    expect(kindOf({ ...attack, kind: 'expectation', test: { control: 'WAF' } })).toBe('attack_simulation');
    expect(kindOf({ ...attack, kind: 'expectation', test: undefined, subject: { code: 'tls13_supported', name: 'TLS 1.3 supported' } })).toBe('compliance_check');
    expect(kindOf({ ...attack, kind: 'expectation', result: null })).toBe('result_missing');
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
    expect(refusal({ ...attack, test: { ...attack.test, platform: 'EDR' } })).toBe('invalid_message');
    expect(refusal({ ...everyField, provenance: { ...everyField.provenance, simulation: 'sim-12' } })).toBe('invalid_message');
    for (const field of ['scenario', 'run', 'runName', 'inject', 'injectorContract', 'product']) {
      expect(refusal({ ...everyField, provenance: { ...everyField.provenance, [field]: 'x' } }), field).toBe('invalid_message');
    }
    expect(refusal({ ...everyField, provenance: { campaign: { name: 'A campaign with no id' } } })).toBe('invalid_message');
    expect(refusal({ ...everyField, provenance: { campaign: { id: '' } } })).toBe('invalid_message');
  });

  it('refuses as an invalid message a value out of its type or its closed list', () => {
    expect(refusal({ ...vulnerability, kind: 'weakness' })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, subSource: 'GitHub' })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, asset: { assetId: 'not-a-uuid' } })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, observedAt: 'yesterday' })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, severity: { level: 'severe' } })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, subject: { code: 'CVE-2024-38063', cwe: ['327'] } })).toBe('invalid_message');
    expect(refusal({ ...attack, test: { function: 'prevent', technique: 'PowerShell' } })).toBe('invalid_message');
    expect(refusal({ ...everyField, effects: { controls: [{ id: 'DIT-PQC', measures: { reach: 1.5 } }] } })).toBe('invalid_message');
  });

  it('accepts every hint the identity matcher reads, and refuses one it does not know or a list beyond its bound', () => {
    const hints = {
      hostname: 'web', fqdn: 'web.corp.example', cloudId: 'vm-7', hardwareUuid: 'hw-1', directoryDeviceId: 'dev-1',
      macAddresses: ['aa:bb:cc:dd:ee:01'], defenderMachineId: 'mde-1', endpointUrl: 'https://llm.corp.example/v1', directoryObjectId: 'obj-1', sid: 'S-1-5-21-1-2-3-1001',
    };
    expect(refusal({ ...vulnerability, asset: { sourceAssetId: 'device-1', hints } })).toBeNull();
    expect(refusal({ ...vulnerability, asset: { sourceAssetId: 'device-1', hints: { ipAddress: '10.0.0.4' } } })).toBe('invalid_message');
    expect(refusal({ ...vulnerability, asset: { sourceAssetId: 'device-1', hints: { macAddresses: Array.from({ length: 17 }, () => 'aa:bb:cc:dd:ee:01') } } })).toBe('invalid_message');
  });

  it('refuses a version it does not know', () => {
    expect(refusal({ ...vulnerability, version: '2.0' })).toBe('unknown_version');
  });

  it('refuses a result on a defect and a test without one', () => {
    expect(refusal({ ...vulnerability, result: 'fail' })).toBe('result_not_allowed');
    expect(refusal({ ...attack, result: null })).toBe('result_missing');
    expect(refusal({ ...attack, kind: 'compliance_check', test: undefined, result: null })).toBe('result_missing');
  });

  it('refuses an attack simulation naming nothing it tests and a compliance check naming an attack', () => {
    expect(refusal({ ...attack, test: undefined })).toBe('tests_contradict_kind');
    expect(refusal({ ...attack, subSource: 'tls-pqc', test: {}, subject: { code: 'tls13_supported' } })).toBe('tests_contradict_kind');
    expect(refusal({ ...attack, kind: 'compliance_check' })).toBe('tests_contradict_kind');
    expect(refusal({ ...attack, kind: 'compliance_check', test: { control: 'EDR' } })).toBe('tests_contradict_kind');
    expect(refusal({ ...attack, kind: 'compliance_check', test: undefined, tests: { function: 'detect' } })).toBe('tests_contradict_kind');
  });

  it('refuses a status its kind does not allow', () => {
    for (const status of ['fixed', 'withdrawn', 'not_reported'] as const) {
      expect(refusal({ ...attack, status })).toBe('status_not_allowed');
      expect(refusal({ ...attack, kind: 'compliance_check', test: undefined, status })).toBe('status_not_allowed');
    }
    expect(refusal({ ...vulnerability, status: 'retired' })).toBe('status_not_allowed');
  });

  it('reads a message sending the older `tests` as the cell it names: the first technique, the function and the first control of the family', () => {
    const cellOf = (message: unknown) => {
      const parsed = parseObservationMessage(message);
      return 'message' in parsed ? parsed.message.test : parsed.refusal;
    };
    const { test: _test, ...withoutTest } = attack;

    expect(cellOf({ ...withoutTest, tests: { techniques: ['T1059.001', 'T1078'], function: 'prevent', defenceFamily: 'XDR' } }))
      .toEqual({ control: 'EDR', function: 'prevent', technique: 'T1059.001', procedure: null });
    expect(cellOf({ ...withoutTest, tests: { techniques: ['T1059.001'], function: 'detect', defenceFamily: 'SOAR' } }))
      .toEqual({ control: 'SOC', function: 'detect', technique: 'T1059.001', procedure: null });
    expect(cellOf({ ...withoutTest, tests: { techniques: ['T1059.001'], defenceFamily: 'EDR' } }))
      .toEqual({ control: 'EDR', function: null, technique: null, procedure: null });
    expect(cellOf({ ...withoutTest, tests: { techniques: ['T1059.001'], function: 'detect', defenceFamily: 'NO_SUCH_FAMILY' } }))
      .toEqual({ control: null, function: 'detect', technique: 'T1059.001', procedure: null });
  });

  it('refuses a message that sends both `test` and `tests`, and a cell naming a technique without its function', () => {
    expect(refusal({ ...attack, tests: { techniques: ['T1059.001'], function: 'prevent' } })).toBe('invalid_message');
    expect(refusal({ ...attack, test: { control: 'EDR', technique: 'T1059.001' } })).toBe('invalid_message');
  });

  it('accepts a cell naming only a control, or only a function with a technique, and gives the message no cell when it names none', () => {
    const cellOf = (message: unknown) => {
      const parsed = parseObservationMessage(message);
      return 'message' in parsed ? parsed.message.test : parsed.refusal;
    };

    expect(refusal({ ...attack, test: { control: 'SAT' } })).toBeNull();
    expect(refusal({ ...attack, test: { function: 'detect', technique: 'T1003' } })).toBeNull();
    expect(cellOf({ ...attack, test: { control: 'SAT' } })).toEqual({ control: 'SAT', function: null, technique: null, procedure: null });
    expect(cellOf({ ...vulnerability })).toBeNull();
  });

  describe('the procedure of an attack cell', () => {
    const withProcedure = (procedure: unknown) => ({ ...attack, test: { control: 'EDR', function: 'prevent', technique: 'T1059.001', procedure } });
    const procedureOf = (message: unknown) => {
      const parsed = parseObservationMessage(message);
      return 'message' in parsed ? parsed.message.test?.procedure : parsed.refusal;
    };

    it('accepts an id prefixed by its tool and a name, and trims the name', () => {
      expect(refusal(withProcedure({ id: 'openaev:7ae7102c', name: 'PowerShell download cradle' }))).toBeNull();
      expect(procedureOf(withProcedure({ id: 'openaev:7ae7102c', name: '  PowerShell download cradle ' }))).toEqual({ id: 'openaev:7ae7102c', name: 'PowerShell download cradle' });
    });

    it('refuses an id that names no tool, or has nothing after it', () => {
      expect(refusal(withProcedure({ id: '7ae7102c', name: 'PowerShell' }))).toBe('invalid_message');
      expect(refusal(withProcedure({ id: 'openaev:', name: 'PowerShell' }))).toBe('invalid_message');
      expect(refusal(withProcedure({ id: 'OpenAEV:7ae', name: 'PowerShell' }))).toBe('invalid_message');
    });

    it('refuses a blank name', () => {
      expect(refusal(withProcedure({ id: 'openaev:7ae7102c', name: '' }))).toBe('invalid_message');
      expect(refusal(withProcedure({ id: 'openaev:7ae7102c', name: '   ' }))).toBe('invalid_message');
    });

    it('refuses a procedure on a cell that names no technique', () => {
      expect(refusal({ ...attack, test: { control: 'EDR', procedure: { id: 'openaev:7ae7102c', name: 'PowerShell' } } })).toBe('invalid_message');
      expect(refusal({ ...attack, test: { control: 'EDR', function: 'prevent', procedure: { id: 'openaev:7ae7102c', name: 'PowerShell' } } })).toBe('invalid_message');
    });

    it('reads a cell with no procedure, or a null one, as having none', () => {
      expect(procedureOf(attack)).toBeNull();
      expect(procedureOf(withProcedure(null))).toBeNull();
    });
  });

  it('accepts an attack with no subject, and refuses a subject-less misconfiguration', () => {
    const { subject: _subject, ...withoutSubject } = attack as ObservationMessage & { subject?: unknown };

    expect(refusal(withoutSubject)).toBeNull();
    expect(refusal({ ...withoutSubject, kind: 'misconfiguration', test: undefined, result: undefined })).toBe('subject_missing');
  });

  it('refuses a subject with neither a code nor a name, and a vulnerability that names no CVE', () => {
    expect(refusal({ ...vulnerability, kind: 'misconfiguration', subject: { code: ' ', name: null } })).toBe('subject_missing');
    expect(refusal({ ...vulnerability, subject: { code: 'GHSA-jfh8-c2jp-5v3q' } })).toBe('subject_not_cve');
  });

  it('takes metadata of each type whose value reads as its type', () => {
    expect(refusal({ ...vulnerability, metadata: [
      { label: 'Port', value: 443, type: 'number' },
      { label: 'Agent', value: 'dc01-agent-2', type: 'text' },
      { label: 'Elevated', value: false, type: 'boolean' },
      { label: 'Scanned', value: '2026-12-16', type: 'date' },
      { label: 'Played at', value: '2026-12-16T09:21:00Z', type: 'date' },
      { label: 'Report', value: 'https://scanner.example/r/1', type: 'url' },
    ] })).toBeNull();
    expect(refusal({ ...vulnerability, metadata: null })).toBeNull();
  });

  it('refuses metadata whose labels repeat, whatever their case', () => {
    expect(refusal({ ...vulnerability, metadata: [{ label: 'Port', value: 443, type: 'number' }, { label: ' port ', value: 8443, type: 'number' }] })).toBe('metadata_invalid');
  });

  it('refuses a metadata value that does not read as its type', () => {
    for (const entry of [
      { label: 'Port', value: '443', type: 'number' },
      { label: 'Elevated', value: 'yes', type: 'boolean' },
      { label: 'Agent', value: ' ', type: 'text' },
      { label: 'Agent', value: 'x'.repeat(2049), type: 'text' },
      { label: 'Scanned', value: 'yesterday', type: 'date' },
      { label: 'Report', value: 'javascript:alert(1)', type: 'url' },
      { label: 'Report', value: 'not a url', type: 'url' },
      { label: ' ', value: 'x', type: 'text' },
    ] as const) {
      expect(refusal({ ...vulnerability, metadata: [entry] }), JSON.stringify(entry)).toBe('metadata_invalid');
    }
  });

  it('refuses the location a message no longer carries', () => {
    expect(parseObservationMessage({ ...vulnerability, location: { port: 443 } })).toEqual({ refusal: 'invalid_message' });
  });
});

describe('isClosingStatus', () => {
  it('reads every status but open as a closing', () => {
    expect(isClosingStatus('open')).toBe(false);
    expect((['fixed', 'withdrawn', 'not_reported', 'retired'] as const).every((status) => isClosingStatus(status))).toBe(true);
  });
});

describe('tallyUnapplied', () => {
  it('counts what was not accepted as sent by outcome and reason, across calls', () => {
    const tally = tallyUnapplied(new Map(), [
      { answer: { outcome: 'accepted' } },
      { answer: { outcome: 'accepted', note: 'tests_differ' } },
      { answer: { outcome: 'accepted', ignoredEffects: { controls: ['NOPE'], techniques: [] } } },
      { answer: { outcome: 'refused', reason: 'subject_missing' } },
      { answer: { outcome: 'refused', reason: 'subject_missing' } },
    ]);
    tallyUnapplied(tally, [{ answer: { outcome: 'asset_unknown' } }, { answer: { outcome: 'ignored', reason: 'older' } }]);

    expect(Object.fromEntries(tally)).toEqual({ 'accepted:tests_differ': 1, 'accepted:effects_ignored': 1, 'refused:subject_missing': 2, 'asset_unknown': 1, 'ignored:older': 1 });
  });
});
