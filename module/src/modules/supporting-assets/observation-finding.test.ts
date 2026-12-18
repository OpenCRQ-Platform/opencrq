import { describe, expect, it } from 'vitest';
import type { ObservationMessage, ValidObservationMessage } from './observation-message';
import { findingColumnsOf } from './observation-finding';
import { observationMessageSchema } from './observation-message';

const ASSET_ID = '0193f2a0-0000-7000-8000-000000000001';
const references = {
  cveIds: new Map([['CVE-2024-1234', 'cve-row-1']]),
  techniqueIds: new Map([['T1059.001', 'technique-row-1']]),
};

const valid = (message: Omit<ObservationMessage, 'version' | 'id' | 'asset'>): ValidObservationMessage =>
  observationMessageSchema.parse({ version: '1.0', id: 'id-1', asset: { assetId: ASSET_ID }, ...message });

const none = {
  cveId: null,
  mitreTechniqueId: null,
  expectationType: null,
  securityPlatformType: null,
  sourceScenarioId: null,
  misconfigurationCheck: null,
  misconfigurationKind: null,
  misconfigurationPort: null,
  misconfigurationDetail: null,
};

describe('findingColumnsOf', () => {
  it('files a vulnerability under the CVE row its code names, and nothing for a CVE the tenant does not hold', () => {
    expect(findingColumnsOf('microsoft_graph', valid({ kind: 'vulnerability', subject: { code: 'CVE-2024-1234' } }), references))
      .toEqual({ ...none, cveId: 'cve-row-1' });
    expect(findingColumnsOf('microsoft_graph', valid({ kind: 'vulnerability', subject: { code: 'CVE-2024-9999' } }), references)).toBeNull();
  });

  it('files a tested technique under the technique, the function, the defence family and the campaign it was played in, never its scope', () => {
    const message = valid({
      kind: 'attack_simulation',
      subject: { code: 'T1059.001:detection:SIEM' },
      tests: { techniques: ['T1059.001'], function: 'detect', defenceFamily: 'SIEM' },
      result: 'fail',
      scope: 'network',
      provenance: { campaign: { id: 'scenario-1', name: 'Ransomware drill' } },
    });

    expect(findingColumnsOf('openaev', message, references)).toEqual({
      ...none,
      mitreTechniqueId: 'technique-row-1',
      expectationType: 'detection',
      securityPlatformType: 'SIEM',
      sourceScenarioId: 'scenario-1',
    });
    expect(findingColumnsOf('openaev', valid({ ...message, tests: { techniques: ['T9999'], function: 'detect' } }), references)).toBeNull();
  });

  it('files a tls-pqc check under its kind, read back from its code, on the port of its location', () => {
    const check = valid({ kind: 'compliance_check', subSource: 'tls-pqc', subject: { code: 'tls13_supported' }, result: 'pass', location: { port: 443 } });

    expect(findingColumnsOf('openaev', check, references))
      .toEqual({ ...none, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_tls13', misconfigurationPort: 443 });
    expect(findingColumnsOf('openaev', valid({ kind: 'misconfiguration', subSource: 'tls-pqc', subject: { code: 'unrecognised_line' } }), references))
      .toEqual({ ...none, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'unrecognised_line' });
    expect(findingColumnsOf('openaev', valid({ ...check, subject: { code: 'no_such_check' } }), references)).toBeNull();
    expect(findingColumnsOf('openaev', valid({ ...check, kind: 'attack_simulation', tests: { defenceFamily: 'TLS' } }), references)).toBeNull();
  });

  it('files a weakness by its name under the check of the source that reports it, and nothing for a source that reports none', () => {
    const weakness = valid({ kind: 'misconfiguration', subject: { name: ' SMB signing not required ' } });

    expect(findingColumnsOf('openaev', weakness, references))
      .toEqual({ ...none, misconfigurationCheck: 'openaev-weakness', misconfigurationKind: 'openaev_weakness', misconfigurationDetail: 'SMB signing not required' });
    expect(findingColumnsOf('xtm_one', weakness, references))
      .toEqual({ ...none, misconfigurationCheck: 'xtm-one-weakness', misconfigurationKind: 'xtm_one_weakness', misconfigurationDetail: 'SMB signing not required' });
    expect(findingColumnsOf('microsoft_graph', weakness, references)).toBeNull();
  });

  it('files an external connector\'s misconfiguration by its code, else its name, whatever the connector', () => {
    const coded = valid({ kind: 'misconfiguration', subject: { code: ' SMB-SIGNING-OFF ', name: 'SMB signing not required' } });
    const named = valid({ kind: 'misconfiguration', subject: { name: ' SMB signing not required ' } });
    const outside = { ...none, misconfigurationCheck: 'outside-weakness', misconfigurationKind: 'outside_weakness' };

    expect(findingColumnsOf('acme_scanner', coded, references)).toEqual({ ...outside, misconfigurationDetail: 'SMB-SIGNING-OFF' });
    expect(findingColumnsOf('other_scanner', coded, references)).toEqual({ ...outside, misconfigurationDetail: 'SMB-SIGNING-OFF' });
    expect(findingColumnsOf('acme_scanner', named, references)).toEqual({ ...outside, misconfigurationDetail: 'SMB signing not required' });
  });
});
