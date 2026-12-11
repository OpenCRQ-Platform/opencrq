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
  misconfiguration: { check: 'tls-pqc', kind: 'weak_certificate', port: 443, detail: null, counted: true, line: null },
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
  ageDays: 2,
};

const renderNameCell = (row: FindingTableRow) => {
  const [nameColumn] = findingsTableColumns({ showState: false, showAsset: false });
  return render(<DataPageLayout data={[row]} columns={[nameColumn]} storageKey="findings-columns-test" hideToolbar />);
};

describe('findingsTableColumns finding cell', () => {
  it('should name a check a rule counts by its untranslated identifier and port, with no mention', () => {
    renderNameCell(MISCONFIGURATION_ROW);

    expect(screen.getByText('Certificate not weak (port 443)')).toBeTruthy();
    expect(screen.queryByText('No effect on the engine')).toBeNull();
    expect(screen.queryByText('tls-pqc')).toBeNull();
  });

  it('should say a misconfiguration no rule counts has no effect on the engine', () => {
    renderNameCell({ ...MISCONFIGURATION_ROW, misconfiguration: { ...MISCONFIGURATION_ROW.misconfiguration!, counted: false } });

    expect(screen.getByText('Certificate not weak (port 443)')).toBeTruthy();
    expect(screen.getByText('No effect on the engine')).toBeTruthy();
  });

  it('should show the text of a line the connector does not recognise, with the mention', () => {
    renderNameCell({
      ...MISCONFIGURATION_ROW,
      misconfiguration: { check: 'tls-pqc', kind: 'unrecognised_line', port: null, detail: null, counted: false, line: 'portal.example:443: hybrid key agreement missing' },
    });

    expect(screen.getByText('portal.example:443: hybrid key agreement missing')).toBeTruthy();
    expect(screen.getByText('No effect on the engine')).toBeTruthy();
  });
});
