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
    expect(findingColumnsOf(valid({ kind: 'vulnerability', subject: { code: 'CVE-2024-1234' } }), references))
      .toEqual({ ...none, cveId: 'cve-row-1' });
    expect(findingColumnsOf(valid({ kind: 'vulnerability', subject: { code: 'CVE-2024-9999' } }), references)).toBeNull();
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
      expect(findingColumnsOf(attack({ control: 'EDR', function: 'detect', technique: 'T1059.001' }), references)).toEqual({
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
      expect(findingColumnsOf(attack({ control: 'EDR', function: 'detect', technique: 'T1059.001', procedure: { id: 'openaev:7ae7102c', name: 'PowerShell download cradle' } }), references))
        .toMatchObject({ attackTechnique: 'T1059.001', attackProcedureId: 'openaev:7ae7102c' });
    });

    it('is filed with no control row and an empty platform type when its cell names no control', () => {
      expect(findingColumnsOf(attack({ function: 'prevent', technique: 'T1059.001' }), references)).toEqual({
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
      expect(findingColumnsOf(attack({ control: 'NOPE', function: 'detect', technique: 'T1059.001' }), references)).toMatchObject({
        mitreTechniqueId: 'technique-row-1',
        securityPlatformType: '',
        attackCapabilityId: null,
        attackFunction: 'detect',
        attackTechnique: 'T1059.001',
      });
    });

    it('is filed under its control alone, with no expectation type, when its cell names no technique', () => {
      expect(findingColumnsOf(attack({ control: 'EDR', function: 'prevent' }), references)).toEqual({
        ...none,
        securityPlatformType: 'EDR',
        sourceScenarioId: 'scenario-1',
        attackCapabilityId: 'capability-row-1',
        attackFunction: 'prevent',
      });
    });

    it('is filed nowhere when it names a technique ATT&CK does not hold, or only a control the catalogue does not hold', () => {
      expect(findingColumnsOf(attack({ control: 'EDR', function: 'detect', technique: 'T9999' }), references)).toBeNull();
      expect(findingColumnsOf(attack({ control: 'NOPE', function: 'detect' }), references)).toBeNull();
    });
  });

  it('files a compliance check under its folded name whatever its source, its code and the port its metadata names', () => {
    const check = valid({ kind: 'compliance_check', subSource: 'tls-pqc', subject: { code: 'tls13_supported', name: ' TLS  1.3 Supported ' }, result: 'pass', metadata: [{ label: 'Port', value: 443, type: 'number' }] });

    expect(findingColumnsOf(check, references)).toEqual({ ...none, checkName: 'tls 1.3 supported' });
    expect(findingColumnsOf(valid({ ...check, subSource: 'cis', subject: { code: 'other', name: 'TLS 1.3 supported' } }), references))
      .toEqual({ ...none, checkName: 'tls 1.3 supported' });
    expect(findingColumnsOf(valid({ kind: 'misconfiguration', subSource: 'tls-pqc', subject: { code: 'unrecognised_line' } }), references))
      .toEqual({ ...none, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'unrecognised_line' });
    expect(findingColumnsOf(valid({ ...check, kind: 'attack_simulation', test: { control: 'NOPE' } }), references)).toBeNull();
  });

  it('files a misconfiguration under one label by its code, else its name, whatever the source that reports it', () => {
    const coded = valid({ kind: 'misconfiguration', subject: { code: ' SMB-SIGNING-OFF ', name: 'SMB signing not required' } });
    const named = valid({ kind: 'misconfiguration', subject: { name: ' SMB signing not required ' } });
    const reported = { ...none, misconfigurationCheck: 'reported-weakness', misconfigurationKind: 'reported_weakness' };

    expect(findingColumnsOf(coded, references)).toEqual({ ...reported, misconfigurationDetail: 'SMB-SIGNING-OFF' });
    expect(findingColumnsOf(named, references)).toEqual({ ...reported, misconfigurationDetail: 'SMB signing not required' });
    expect(findingColumnsOf(valid({ kind: 'misconfiguration', subSource: 'tls-pqc', subject: { code: 'other_line', name: 'Other line' } }), references))
      .toEqual({ ...reported, misconfigurationDetail: 'other_line' });
  });
});
