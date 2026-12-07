/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FAILED, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { ThirdPartyXtmOneTab } from './third-party-xtm-one-tab';

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const THIRD_PARTY_ID = '0193a0b4-0000-7000-8000-000000000001';
const INGEST = { id: '0193a0b4-0000-7000-8000-00000000000a', name: 'Ledgerline Ingestion API', derivedName: null, categoryId: 'host', dataLinks: [] };
const FILES = { id: '0193a0b4-0000-7000-8000-00000000000b', name: 'Ledgerline Secure File Drop', derivedName: null, categoryId: 'host', dataLinks: [] };

const CASE = {
  id: 'case-1',
  title: 'Move Ledgerline ingestion off RSA key exchange',
  state: 'remediating',
  priority: 'high',
  ownerName: 'Alice Martin',
  openedAt: '2026-11-20T10:00:00.000Z',
  url: 'http://xtm-one.example/ctem/cases/case-1',
  endpointIds: [INGEST.id, FILES.id],
};

const render = (cases: unknown) => renderWithTrpc(<ThirdPartyXtmOneTab thirdPartyId={THIRD_PARTY_ID} />, {
  answers: { 'thirdParties.getThirdPartyEndpoints': [INGEST, FILES], 'thirdParties.getThirdPartyCtemCases': cases },
});

describe('ThirdPartyXtmOneTab', () => {
  it('should list each case with its endpoints, state, priority, owner and opening date, linked to XTM One', async () => {
    render({ available: true, truncated: false, cases: [CASE, { ...CASE, id: 'case-2', title: 'Closed case', state: 'resolved', priority: null, ownerName: null, endpointIds: [FILES.id], url: 'http://xtm-one.example/ctem/cases/case-2' }] });

    expect(await screen.findByText('Move Ledgerline ingestion off RSA key exchange')).toBeTruthy();
    expect(screen.getByText('Ledgerline Ingestion API, Ledgerline Secure File Drop')).toBeTruthy();
    expect(screen.getByText('Ledgerline Secure File Drop')).toBeTruthy();
    expect(screen.getByText('Remediating')).toBeTruthy();
    expect(screen.getByText('Resolved')).toBeTruthy();
    expect(screen.getByText('High')).toBeTruthy();
    expect(screen.getByText('Alice Martin')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /Case/ }).map((link) => link.getAttribute('href'))).toEqual([
      'http://xtm-one.example/ctem/cases/case-1',
      'http://xtm-one.example/ctem/cases/case-2',
    ]);
  });

  it.each([
    ['XTM One could not be read', { available: false }],
    ['the call failed', FAILED],
  ])('should say the cases are unknown when %s, never that there is none', async (_case, answer) => {
    render(answer);

    expect(await screen.findByText(/XTM One could not be read/)).toBeTruthy();
    expect(screen.queryByText(/shows you no CTEM case/)).toBeNull();
  });

  it('should say XTM One shows the reader no case when it answers none', async () => {
    render({ available: true, truncated: false, cases: [] });

    expect(await screen.findByText("XTM One shows you no CTEM case on this third party's endpoints.")).toBeTruthy();
  });

  it('should say the list is cut when XTM One holds more cases than it shows', async () => {
    render({ available: true, truncated: true, cases: [CASE] });

    expect(await screen.findByText(/holds more cases on these endpoints/)).toBeTruthy();
  });
});
