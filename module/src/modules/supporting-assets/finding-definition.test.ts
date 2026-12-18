import { describe, expect, it } from 'vitest';
import type { ValidObservationMessage } from './observation-message';
import { attackCellIdentifier, definitionTestsDiffer, findingDefinitionIdentifier, findingDefinitionOfMessage, mappingSubjectOfMessage } from './finding-definition';
import { observationMessageSchema } from './observation-message';

const FINDING_ID = '0193f2a0-0000-7000-8000-000000000001';
const CVE_ROW_ID = '0193f2a0-0000-7000-8000-000000000002';

const message = (value: Record<string, unknown>): ValidObservationMessage => observationMessageSchema.parse({
  version: '1.0',
  id: 'observation-1',
  asset: { sourceAssetId: 'device-1' },
  ...value,
});

describe('findingDefinitionIdentifier', () => {
  it('files under the code trimmed, whatever the name', () => {
    expect(findingDefinitionIdentifier(' hybrid_key_exchange\t', 'Hybrid key exchange')).toBe('hybrid_key_exchange');
  });

  it('folds the name when there is no code: whitespace runs collapsed, trimmed, ASCII letters lower-cased', () => {
    expect(findingDefinitionIdentifier(null, '  Directory \t\n LISTING ')).toBe('directory listing');
    expect(findingDefinitionIdentifier('  ', 'GitHub: js/SQL-Injection')).toBe('github: js/sql-injection');
  });

  it('leaves letters beyond ASCII and non-ASCII spaces as they are, so no locale decides', () => {
    expect(findingDefinitionIdentifier(null, 'ÉCHEC\u00a0TLS')).toBe('Échec\u00a0tls');
  });

  it('gives none when the code and the name are blank', () => {
    expect(findingDefinitionIdentifier(null, ' \t ')).toBeNull();
  });
});

describe('findingDefinitionOfMessage', () => {
  it('files a CVE under its id, upper-cased, with the id of its CVE row', () => {
    expect(findingDefinitionOfMessage(message({ kind: 'vulnerability', subject: { code: 'cve-2024-38063 ' } }), { id: FINDING_ID, cveId: CVE_ROW_ID }))
      .toMatchObject({ id: CVE_ROW_ID, kind: 'vulnerability', identifier: 'CVE-2024-38063', code: 'CVE-2024-38063', name: 'CVE-2024-38063', testsTechniques: null });
  });

  it('files a weakness of any source under its folded name, keeping its first spelling as its name', () => {
    expect(findingDefinitionOfMessage(message({ kind: 'misconfiguration', subject: { name: ' GitHub:  Open S3 bucket ', description: 'Public read.' } }), { id: FINDING_ID, cveId: null }))
      .toEqual({
        id: FINDING_ID,
        kind: 'misconfiguration',
        identifier: 'github: open s3 bucket',
        code: null,
        name: 'GitHub:  Open S3 bucket',
        description: 'Public read.',
        testsTechniques: null,
        testsFunction: null,
        testsFamily: null,
        attackCapabilityId: null,
        attackFunction: null,
        attackTechnique: null,
        attackProcedureId: null,
        attackProcedureName: null,
      });
  });

  it('files an attack under its cell, named after its technique, with no code and the control row it tests', () => {
    const attack = message({ kind: 'attack_simulation', result: 'fail', test: { control: 'EDR', function: 'prevent', technique: 'T1059.001' } });

    expect(findingDefinitionOfMessage(attack, { id: FINDING_ID, cveId: null, attackCapabilityId: 'capability-1' }, new Map([['T1059.001', 'PowerShell']])))
      .toMatchObject({
        identifier: 'EDR:prevent:T1059.001',
        code: null,
        name: 'PowerShell',
        testsTechniques: ['T1059.001'],
        testsFunction: 'prevent',
        testsFamily: null,
        attackCapabilityId: 'capability-1',
        attackFunction: 'prevent',
        attackTechnique: 'T1059.001',
      });
  });

  it('names an attack after its technique id when no name is known, and after its control and function when it names no technique', () => {
    const named = (test: Record<string, unknown>) => findingDefinitionOfMessage(message({ kind: 'attack_simulation', result: 'fail', test }), { id: FINDING_ID, cveId: null })?.name;

    expect(named({ control: 'EDR', function: 'prevent', technique: 'T1059.001' })).toBe('T1059.001');
    expect(named({ control: 'SAT', function: 'prevent' })).toBe('SAT prevent');
    expect(named({ function: 'detect', technique: 'T1003' })).toBe('T1003');
  });

  it('names an attack after its procedure, and files the procedure with its definition', () => {
    const attack = message({
      kind: 'attack_simulation',
      result: 'fail',
      test: { control: 'EDR', function: 'prevent', technique: 'T1059.001', procedure: { id: 'openaev:7ae7102c', name: ' PowerShell download cradle ' } },
    });

    expect(findingDefinitionOfMessage(attack, { id: FINDING_ID, cveId: null }, new Map([['T1059.001', 'PowerShell']])))
      .toMatchObject({
        identifier: 'EDR:prevent:T1059.001:openaev:7ae7102c',
        name: 'PowerShell download cradle',
        attackTechnique: 'T1059.001',
        attackProcedureId: 'openaev:7ae7102c',
        attackProcedureName: 'PowerShell download cradle',
      });
  });

  it('files a compliance check under its folded name, its code a label, so two sources naming it alike meet', () => {
    const check = (subject: Record<string, unknown>) => message({ kind: 'compliance_check', result: 'pass', subject });

    expect(findingDefinitionOfMessage(check({ code: 'tls13_supported', name: 'TLS 1.3 supported' }), { id: FINDING_ID, cveId: null }))
      .toMatchObject({ kind: 'compliance_check', identifier: 'tls 1.3 supported', code: 'tls13_supported', name: 'TLS 1.3 supported' });
    expect(findingDefinitionOfMessage(check({ code: 'cis-9.1.1', name: ' TLS  1.3 SUPPORTED' }), { id: FINDING_ID, cveId: null }))
      .toMatchObject({ identifier: 'tls 1.3 supported', code: 'cis-9.1.1' });
  });

  it('lets a rule read a check by its code, and by its folded name when it sent no code', () => {
    const check = (subject: Record<string, unknown>) => message({ kind: 'compliance_check', result: 'pass', subject });

    expect(mappingSubjectOfMessage(check({ code: 'tls13_supported', name: 'TLS 1.3 supported' }))).toMatchObject({ identifier: 'tls 1.3 supported', code: 'tls13_supported' });
    expect(mappingSubjectOfMessage(check({ name: 'TLS 1.3 supported' }))).toMatchObject({ identifier: 'tls 1.3 supported', code: 'tls 1.3 supported' });
  });

  it('files no vulnerability without its CVE row', () => {
    expect(findingDefinitionOfMessage(message({ kind: 'vulnerability', subject: { code: 'CVE-2024-38063' } }), { id: FINDING_ID, cveId: null })).toBeNull();
  });
});

describe('attackCellIdentifier', () => {
  it('lists the levels of the cell down to the last it names, the control left empty when it names none', () => {
    expect(attackCellIdentifier({ control: 'EDR', function: 'prevent', technique: 'T1003.001', procedure: null })).toBe('EDR:prevent:T1003.001');
    expect(attackCellIdentifier({ control: null, function: 'prevent', technique: 'T1003', procedure: null })).toBe(':prevent:T1003');
    expect(attackCellIdentifier({ control: 'SAT', function: 'prevent', technique: null, procedure: null })).toBe('SAT:prevent');
  });

  it('appends the procedure id to the technique, so two procedures of one technique are two identifiers', () => {
    const cell = { control: 'EDR', function: 'prevent' as const, technique: 'T1003.001' };

    expect(attackCellIdentifier({ ...cell, procedure: { id: 'openaev:7ae7102c', name: 'LSASS dump' } })).toBe('EDR:prevent:T1003.001:openaev:7ae7102c');
    expect(attackCellIdentifier({ ...cell, procedure: { id: 'openaev:b2', name: 'LSASS dump' } })).not.toBe(attackCellIdentifier({ ...cell, procedure: { id: 'openaev:7ae7102c', name: 'LSASS dump' } }));
  });
});

describe('definitionTestsDiffer', () => {
  const tests = { testsTechniques: ['T1059.001'], testsFunction: 'prevent' as const, testsFamily: 'EDR' };

  it('compares the techniques, the function and the family', () => {
    expect(definitionTestsDiffer(tests, { ...tests, testsTechniques: ['T1059.001'] })).toBe(false);
    expect(definitionTestsDiffer(tests, { ...tests, testsFamily: 'NDR' })).toBe(true);
    expect(definitionTestsDiffer(tests, { ...tests, testsTechniques: ['T1059.001', 'T1078'] })).toBe(true);
    expect(definitionTestsDiffer({ testsTechniques: null, testsFunction: null, testsFamily: null }, { testsTechniques: null, testsFunction: null, testsFamily: null })).toBe(false);
  });
});
