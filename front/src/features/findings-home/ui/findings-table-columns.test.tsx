/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FindingTableRow } from '../findings-table-utils';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { findingsTableColumns } from './findings-table-columns';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const MISCONFIGURATION_ROW: FindingTableRow = {
  id: 'e1',
  name: 'tls-pqc',
  detail: null,
  kind: 'misconfiguration',
  misconfiguration: { check: null, kind: null, title: 'Certificate not weak', detail: null, counted: true, line: null },
  attack: null,
  currentState: 'applicable',
  listState: 'applicable',
  reappearanceCount: 0,
  stateOrigin: null,
  dismissalType: null,
  score: null,
  band: null,
  pendingVector: false,
  nvdRecordMissing: false,
  assetName: 'portal',
  assetDerivedName: null,
  assetCategoryId: 'host',
  sources: [],
  lastEvaluatedAt: null,
  staleTest: null,
  ageDays: 2,
};

const renderNameCell = (row: FindingTableRow) => {
  const [nameColumn] = findingsTableColumns({ showState: false, showAsset: false });
  return render(<DataPageLayout data={[row]} columns={[nameColumn]} storageKey="findings-columns-test" hideToolbar />);
};

describe('findingsTableColumns finding cell', () => {
  it('should name a compliance check by its definition, with no mention', () => {
    renderNameCell(MISCONFIGURATION_ROW);

    expect(screen.getByText('Certificate not weak')).toBeTruthy();
    expect(screen.queryByText('No effect on the engine')).toBeNull();
    expect(screen.queryByText('tls-pqc')).toBeNull();
  });

  it('should say a misconfiguration no rule counts has no effect on the engine', () => {
    renderNameCell({ ...MISCONFIGURATION_ROW, misconfiguration: { ...MISCONFIGURATION_ROW.misconfiguration!, counted: false } });

    expect(screen.getByText('Certificate not weak')).toBeTruthy();
    expect(screen.getByText('No effect on the engine')).toBeTruthy();
  });

  it('should show the text of a line the connector does not recognise, with the mention', () => {
    renderNameCell({
      ...MISCONFIGURATION_ROW,
      misconfiguration: { check: 'tls-pqc', kind: 'unrecognised_line', title: null, detail: null, counted: false, line: 'portal.example:443: hybrid key agreement missing' },
    });

    expect(screen.getByText('portal.example:443: hybrid key agreement missing')).toBeTruthy();
    expect(screen.getByText('No effect on the engine')).toBeTruthy();
  });
});

const renderColumns = (rows: Array<FindingTableRow>, ids: Array<string>) => {
  const columns = findingsTableColumns({ showState: true, showAsset: false }).filter((column) => ids.includes(column.id ?? ''));
  return render(<DataPageLayout data={rows} columns={columns} storageKey="findings-columns-test" hideToolbar />);
};

describe('findingsTableColumns type, state and last seen', () => {
  it('should show one chip of the three types', () => {
    renderColumns([
      { ...MISCONFIGURATION_ROW, id: 'a', kind: 'attack_simulation' },
      { ...MISCONFIGURATION_ROW, id: 'b', kind: 'misconfiguration' },
      { ...MISCONFIGURATION_ROW, id: 'c', kind: 'vulnerability' },
    ], ['kind']);

    expect(screen.getAllByText(/^(Attack simulation|Misconfiguration|Vulnerability)$/).map((chip) => chip.textContent)).toEqual(['Attack simulation', 'Misconfiguration', 'Vulnerability']);
    expect(screen.queryByText(/Control Response|Configuration check/)).toBeNull();
  });

  it('should read the list state the server returned, whatever the type', () => {
    renderColumns([
      { ...MISCONFIGURATION_ROW, id: 'a', kind: 'vulnerability', currentState: 'dismissed', listState: 'resolved', stateOrigin: 'not_exposed' },
      { ...MISCONFIGURATION_ROW, id: 'b', kind: 'attack_simulation', currentState: 'dismissed', listState: 'passed', stateOrigin: 'not_exposed' },
    ], ['currentState']);

    expect(screen.getByText('Resolved')).toBeTruthy();
    expect(screen.getByText('Passed')).toBeTruthy();
  });

  it('should show the age of a stale attack in place of its date, and the date of any other row', () => {
    renderColumns([
      { ...MISCONFIGURATION_ROW, id: 'a', kind: 'attack_simulation', lastEvaluatedAt: new Date('2026-09-10T12:00:00Z'), staleTest: { since: new Date('2026-09-10T12:00:00Z'), days: 94, afterDays: 35, counts: true } },
      { ...MISCONFIGURATION_ROW, id: 'b', kind: 'vulnerability', lastEvaluatedAt: new Date('2026-08-01T12:00:00Z'), staleTest: null },
    ], ['lastEvaluatedAt']);

    expect(screen.getByText('Last tested 94 days ago')).toBeTruthy();
    expect(screen.getByText('Aug 1, 2026')).toBeTruthy();
    expect(screen.queryByText('Sep 10, 2026')).toBeNull();
  });
});

describe('findingsTableColumns order', () => {
  it('should put the asset second, then the type, the score, the asset type and the reappearances', () => {
    const ids = findingsTableColumns({ showState: true, showAsset: true, showReappearances: true }).map((column) => column.id);

    expect(ids).toEqual(['name', 'assetName', 'kind', 'score', 'assetCategoryId', 'reappearanceCount', 'currentState', 'connectorSource', 'lastEvaluatedAt', 'ageDays']);
  });
});

describe('findingsTableColumns attack cell', () => {
  it('should add a column per level of the cell after the asset, only when asked', () => {
    expect(findingsTableColumns({ showState: false, showAsset: true }).map((column) => column.id)).not.toContain('attackControl');
    const ids = findingsTableColumns({ showState: false, showAsset: true, showAttackCell: true }).map((column) => column.id);

    expect(ids.slice(0, 6)).toEqual(['name', 'assetName', 'attackControl', 'attackFunction', 'attackTechnique', 'attackProcedure']);
  });

  it('should read each level of an attack\'s cell, a dash where one is missing', () => {
    const columns = findingsTableColumns({ showState: false, showAsset: false, showAttackCell: true })
      .filter((column) => (column.id ?? '').startsWith('attack'));
    const rows: Array<FindingTableRow> = [
      { ...MISCONFIGURATION_ROW, id: 'a', kind: 'attack_simulation', misconfiguration: null, attack: { control: 'EDR', function: 'prevent', technique: 'T1003.001', procedure: 'Mimikatz sekurlsa::logonpasswords' } },
      { ...MISCONFIGURATION_ROW, id: 'b', kind: 'attack_simulation', misconfiguration: null, attack: { control: 'SIEM', function: 'detect', technique: 'T1003.001', procedure: null } },
    ];
    render(
      <DataPageLayout
        data={rows}
        columns={columns}
        storageKey="findings-columns-test"
        hideToolbar
      />,
    );

    expect(screen.getByText('EDR')).toBeTruthy();
    expect(screen.getByText('Prevention')).toBeTruthy();
    expect(screen.getByText('Detection')).toBeTruthy();
    expect(screen.getAllByText('T1003.001')).toHaveLength(2);
    expect(screen.getByText('Mimikatz sekurlsa::logonpasswords')).toBeTruthy();
  });
});
