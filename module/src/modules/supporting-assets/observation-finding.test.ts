import { describe, expect, it } from 'vitest';
import type { ObservationMessage, ValidObservationMessage } from './observation-message';
import { findingColumnsOf } from './observation-finding';
import { observationMessageSchema } from './observation-message';

const ASSET_ID = '0193f2a0-0000-7000-8000-000000000001';
const references = {
  cveIds: new Map([['CVE-2024-1234', 'cve-row-1']]),
  techniqueIds: new Map([['T1059.001', 'technique-row-1']]),
  capabilityIds: new Map([['EDR', 'capability-row-1']]),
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
  misconfigurationDetail: null,
  attackCapabilityId: null,
  attackFunction: null,
  attackTechnique: null,
  attackProcedureId: null,
  checkName: null,
};

describe('findingColumnsOf', () => {
  it('files a vulnerability under the CVE row its code names, and nothing for a CVE the tenant does not hold', () => {
    expect(findingColumnsOf('microsoft_graph', valid({ kind: 'vulnerability', subject: { code: 'CVE-2024-1234' } }), references))
      .toEqual({ ...none, cveId: 'cve-row-1' });
    expect(findingColumnsOf('microsoft_graph', valid({ kind: 'vulnerability', subject: { code: 'CVE-2024-9999' } }), references)).toBeNull();
  });

  describe('an attack', () => {
    const attack = (test: Record<string, unknown>) => valid({
      kind: 'attack_simulation',
      test,
      result: 'fail',
      scope: 'network',
      provenance: { campaign: { id: 'scenario-1', name: 'Ransomware drill' } },
    });

    it('is filed under its whole cell and the campaign it was played in, never its scope', () => {
      expect(findingColumnsOf('openaev', attack({ control: 'EDR', function: 'detect', technique: 'T1059.001' }), references)).toEqual({
        ...none,
        mitreTechniqueId: 'technique-row-1',
        expectationType: 'detection',
        securityPlatformType: 'EDR',
        sourceScenarioId: 'scenario-1',
        attackCapabilityId: 'capability-row-1',
        attackFunction: 'detect',
        attackTechnique: 'T1059.001',
      });
    });

    it('carries the id of the procedure its cell names', () => {
      expect(findingColumnsOf('openaev', attack({ control: 'EDR', function: 'detect', technique: 'T1059.001', procedure: { id: 'openaev:7ae7102c', name: 'PowerShell download cradle' } }), references))
        .toMatchObject({ attackTechnique: 'T1059.001', attackProcedureId: 'openaev:7ae7102c' });
    });

    it('is filed with no control row and an empty platform type when its cell names no control', () => {
      expect(findingColumnsOf('openaev', attack({ function: 'prevent', technique: 'T1059.001' }), references)).toEqual({
        ...none,
        mitreTechniqueId: 'technique-row-1',
        expectationType: 'prevention',
        securityPlatformType: '',
        sourceScenarioId: 'scenario-1',
        attackFunction: 'prevent',
        attackTechnique: 'T1059.001',
      });
    });

    it('is filed with an empty platform type when its control is not in the catalogue, keeping its technique', () => {
      expect(findingColumnsOf('openaev', attack({ control: 'NOPE', function: 'detect', technique: 'T1059.001' }), references)).toMatchObject({
        mitreTechniqueId: 'technique-row-1',
        securityPlatformType: '',
        attackCapabilityId: null,
        attackFunction: 'detect',
        attackTechnique: 'T1059.001',
      });
    });

    it('is filed under its control alone, with no expectation type, when its cell names no technique', () => {
      expect(findingColumnsOf('openaev', attack({ control: 'EDR', function: 'prevent' }), references)).toEqual({
        ...none,
        securityPlatformType: 'EDR',
        sourceScenarioId: 'scenario-1',
        attackCapabilityId: 'capability-row-1',
        attackFunction: 'prevent',
      });
    });

    it('is filed nowhere when it names a technique ATT&CK does not hold, or only a control the catalogue does not hold', () => {
      expect(findingColumnsOf('openaev', attack({ control: 'EDR', function: 'detect', technique: 'T9999' }), references)).toBeNull();
      expect(findingColumnsOf('openaev', attack({ control: 'NOPE', function: 'detect' }), references)).toBeNull();
    });
  });

  it('files a compliance check under its folded name whatever its source, its code and the port its metadata names', () => {
    const check = valid({ kind: 'compliance_check', subSource: 'tls-pqc', subject: { code: 'tls13_supported', name: ' TLS  1.3 Supported ' }, result: 'pass', metadata: [{ label: 'Port', value: 443, type: 'number' }] });

    expect(findingColumnsOf('openaev', check, references)).toEqual({ ...none, checkName: 'tls 1.3 supported' });
    expect(findingColumnsOf('acme_scanner', valid({ ...check, subSource: 'cis', subject: { code: 'other', name: 'TLS 1.3 supported' } }), references))
      .toEqual({ ...none, checkName: 'tls 1.3 supported' });
    expect(findingColumnsOf('openaev', valid({ kind: 'misconfiguration', subSource: 'tls-pqc', subject: { code: 'unrecognised_line' } }), references))
      .toEqual({ ...none, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'unrecognised_line' });
    expect(findingColumnsOf('openaev', valid({ kind: 'misconfiguration', subSource: 'tls-pqc', subject: { code: 'no_such_line' } }), references)).toBeNull();
    expect(findingColumnsOf('openaev', valid({ ...check, kind: 'attack_simulation', test: { control: 'NOPE' } }), references)).toBeNull();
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
