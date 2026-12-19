/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { UniqueFindingTableRow } from '../unique-findings-table-utils';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { uniqueFindingsTableColumns } from './unique-findings-table-columns';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const CVE_ROW: UniqueFindingTableRow = {
  id: 'k1',
  name: 'CVE-2023-4966',
  detail: 'Citrix Bleed',
  kind: 'cve',
  type: 'vulnerability',
  expectationType: null,
  misconfigurationCheck: null,
  misconfigurationKind: null,
  misconfigurationDetail: null,
  checkName: null,
  checkTitle: null,
  score: 91,
  band: 'critical',
  worstScore: 85,
  worstBand: 'critical',
  pendingVector: false,
  nvdRecordMissing: false,
  affectedAssetCount: 3,
  knownExploited: true,
  epssPercent: 94,
  attackControls: [],
  attackProcedures: [],
  sources: [],
  ageDays: 4,
  vulnerabilityToken: 'CVE-2023-4966',
};

const TECHNIQUE_ROW: UniqueFindingTableRow = { ...CVE_ROW, id: 'k2', name: 'T1059', detail: 'Command and Scripting Interpreter', kind: 'technique', expectationType: 'detection' };

const MISCONFIGURATION_ROW: UniqueFindingTableRow = {
  ...CVE_ROW,
  id: 'k3',
  name: 'no_hybrid_key_exchange',
  detail: 'tls-pqc',
  kind: 'misconfiguration',
  type: 'compliance_check',
  misconfigurationCheck: 'tls-pqc',
  misconfigurationKind: 'no_hybrid_key_exchange',
  score: null,
  band: null,
  worstScore: null,
  worstBand: null,
  knownExploited: null,
  epssPercent: null,
};

const renderNameCell = (row: UniqueFindingTableRow, renderRowMarks?: (r: UniqueFindingTableRow) => ReactElement) => {
  const [nameColumn] = uniqueFindingsTableColumns(renderRowMarks);
  return render(<DataPageLayout data={[row]} columns={[nameColumn]} storageKey="unique-findings-columns-test" hideToolbar />);
};

describe('uniqueFindingsTableColumns row marks', () => {
  it('should show the marks beside a CVE identifier', () => {
    renderNameCell(CVE_ROW, (r) => <a href={`https://opencti.example/${r.name}`}>{`mark ${r.name}`}</a>);

    expect(screen.getByText('CVE-2023-4966')).toBeTruthy();
    expect(screen.getByText('mark CVE-2023-4966')).toBeTruthy();
  });

  it('should never show marks on a technique row', () => {
    renderNameCell(TECHNIQUE_ROW, (r) => <span>{`mark ${r.name}`}</span>);

    expect(screen.getByText('T1059')).toBeTruthy();
    expect(screen.queryByText('mark T1059')).toBeNull();
  });

  it('should name a check by its untranslated identifier alone, with no marks', () => {
    renderNameCell(MISCONFIGURATION_ROW, (r) => <span>{`mark ${r.name}`}</span>);

    expect(screen.getByText('Hybrid key exchange')).toBeTruthy();
    expect(screen.queryByText('tls-pqc')).toBeNull();
    expect(screen.queryByText('mark no_hybrid_key_exchange')).toBeNull();
  });

  it('should name a weakness by its own words, which tell it apart from another of its kind', () => {
    renderNameCell({ ...MISCONFIGURATION_ROW, misconfigurationCheck: 'reported-weakness', misconfigurationKind: 'reported_weakness', misconfigurationDetail: 'TLS 1.0 enabled' });

    expect(screen.getByText('TLS 1.0 enabled')).toBeTruthy();
  });

  it('should type each row and name the test of a misconfiguration in columns of their own, offered only when asked', () => {
    const columns = uniqueFindingsTableColumns(undefined, { withType: true }).filter((column) => column.id === 'type' || column.id === 'test');
    render(<DataPageLayout data={[CVE_ROW, MISCONFIGURATION_ROW]} columns={columns} storageKey="unique-findings-type-test" hideToolbar />);

    expect(screen.getByText('Vulnerability')).toBeTruthy();
    expect(screen.getByText('Compliance check')).toBeTruthy();
    expect(screen.getByText('tls-pqc')).toBeTruthy();
    expect(uniqueFindingsTableColumns().some((column) => column.id === 'type' || column.id === 'test')).toBe(false);
  });

  it('should render the identifier alone without a marks renderer', () => {
    const { container } = renderNameCell(CVE_ROW);

    expect(screen.getByText('CVE-2023-4966')).toBeTruthy();
    expect(container.querySelector('a')).toBeNull();
  });
});
