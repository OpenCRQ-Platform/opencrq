import { describe, expect, it } from 'vitest';
import type { ValidObservationMessage } from './observation-message';
import { definitionTestsDiffer, findingDefinitionIdentifier, findingDefinitionOfMessage } from './finding-definition';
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
      });
  });

  it('keeps what an attack tests', () => {
    const definition = findingDefinitionOfMessage(message({
      kind: 'attack_simulation',
      result: 'fail',
      subject: { code: 'T1059.001:prevention:EDR', name: 'PowerShell' },
      tests: { techniques: ['T1059.001'], function: 'prevent', defenceFamily: 'EDR' },
    }), { id: FINDING_ID, cveId: null });

    expect(definition).toMatchObject({ identifier: 'T1059.001:prevention:EDR', testsTechniques: ['T1059.001'], testsFunction: 'prevent', testsFamily: 'EDR' });
  });

  it('files no vulnerability without its CVE row', () => {
    expect(findingDefinitionOfMessage(message({ kind: 'vulnerability', subject: { code: 'CVE-2024-38063' } }), { id: FINDING_ID, cveId: null })).toBeNull();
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
