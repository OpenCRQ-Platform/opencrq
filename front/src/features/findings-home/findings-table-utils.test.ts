import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { FindingTableSource } from './findings-table-utils';
import { toFindingSort, toFindingTableRow } from './findings-table-utils';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const source = (overrides: Partial<FindingTableSource>): FindingTableSource => ({
  evidenceId: 'e1',
  type: 'misconfiguration',
  cveId: null,
  cveTitle: null,
  mitreTechniqueExternalId: null,
  mitreTechniqueName: null,
  expectationType: null,
  misconfigurationCheck: null,
  misconfigurationKind: null,
  misconfigurationCounted: null,
  misconfigurationLine: null,
  attackControl: null,
  attackFunction: null,
  attackTechnique: null,
  attackProcedure: null,
  currentState: 'applicable',
  listState: 'applicable',
  reappearanceCount: 0,
  stateOrigin: null,
  dismissalType: null,
  score: null,
  band: null,
  pendingVector: false,
  nvdRecordMissing: false,
  assetName: null,
  assetDerivedName: null,
  assetCategoryId: null,
  sources: [],
  lastEvaluatedAt: null,
  staleTest: null,
  firstSeenAt: null,
  ...overrides,
});

describe('toFindingTableRow', () => {
  it('should name a CVE finding by its id and detail it by its title', () => {
    const row = toFindingTableRow(source({ type: 'vulnerability', cveId: 'CVE-2024-3400', cveTitle: 'PAN-OS injection', mitreTechniqueName: 'ignored' }));
    expect(row).toMatchObject({ name: 'CVE-2024-3400', detail: 'PAN-OS injection', kind: 'vulnerability' });
  });

  it('should name a technique test by its external id and append the function it tests to its name', () => {
    const row = toFindingTableRow(source({ type: 'attack_simulation', mitreTechniqueExternalId: 'T1003', mitreTechniqueName: 'OS Credential Dumping', expectationType: 'prevention' }));
    expect(row).toMatchObject({ name: 'T1003', detail: 'OS Credential Dumping, Prevention', kind: 'attack_simulation' });
  });

  it('should take the type the server read off the definition, a tls-pqc check being a compliance check', () => {
    expect(toFindingTableRow(source({ type: 'compliance_check', misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_tls13' })).kind).toBe('compliance_check');
    expect(toFindingTableRow(source({ misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'unrecognised_line' })).kind).toBe('misconfiguration');
  });

  it('should keep the stale reading of an attack the server computed', () => {
    const staleTest = { since: new Date('2026-09-10T12:00:00Z'), days: 94, afterDays: 35, counts: true };
    expect(toFindingTableRow(source({ type: 'attack_simulation', staleTest })).staleTest).toEqual(staleTest);
  });

  it('should name a misconfiguration by the check that found it and keep its defect and port for the table to word', () => {
    const row = toFindingTableRow(source({ type: 'compliance_check', misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_tls13' }));
    expect(row).toMatchObject({
      name: 'tls-pqc',
      kind: 'compliance_check',
      misconfiguration: { check: 'tls-pqc', kind: 'no_tls13' },
    });
  });

  it('should keep whether a rule counts the misconfiguration and the line of one the connector does not recognise', () => {
    const counted = toFindingTableRow(source({ misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'weak_certificate', misconfigurationCounted: true }));
    const unrecognised = toFindingTableRow(source({
      misconfigurationCheck: 'tls-pqc',
      misconfigurationKind: 'unrecognised_line',
      misconfigurationCounted: false,
      misconfigurationLine: 'a.example:443: hybrid key agreement missing',
    }));

    expect(counted.misconfiguration).toMatchObject({ counted: true, line: null });
    expect(unrecognised.misconfiguration).toMatchObject({ counted: false, line: 'a.example:443: hybrid key agreement missing' });
  });

  it('should carry no misconfiguration on a CVE or a technique finding', () => {
    expect(toFindingTableRow(source({ cveId: 'CVE-2024-3400' })).misconfiguration).toBeNull();
  });

  it('should count the age in whole days since first seen', () => {
    const row = toFindingTableRow(
      source({ firstSeenAt: new Date('2026-09-20T12:00:00Z') }),
      new Date('2026-09-26T12:00:00Z'),
    );
    expect(row.ageDays).toBe(6);
  });
});

describe('toFindingSort', () => {
  it('should ask for the latest first sighting first when the youngest finding comes first', () => {
    expect(toFindingSort({ id: 'ageDays', desc: false })).toEqual({ sortBy: 'firstSeenAt', sortDesc: true });
    expect(toFindingSort({ id: 'ageDays', desc: true })).toEqual({ sortBy: 'firstSeenAt', sortDesc: false });
  });

  it('should keep the direction of a column sorted on its own value', () => {
    expect(toFindingSort({ id: 'assetName', desc: false })).toEqual({ sortBy: 'assetName', sortDesc: false });
  });

  it('should fall back to the highest score first with no sort or an unsortable column', () => {
    expect(toFindingSort(undefined)).toEqual({ sortBy: 'score', sortDesc: true });
    expect(toFindingSort({ id: 'sources', desc: false })).toEqual({ sortBy: 'score', sortDesc: true });
  });
});
