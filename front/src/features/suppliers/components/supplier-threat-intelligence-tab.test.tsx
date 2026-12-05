/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as TanstackRouter from '@tanstack/react-router';
import type { Supplier } from './supplier-types';
import { FAILED, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { SupplierThreatIntelligenceTab } from './supplier-threat-intelligence-tab';

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<typeof TanstackRouter>(),
  useNavigate: () => vi.fn(),
}));

vi.mock('./supplier-form-drawer', () => ({
  SupplierFormDrawer: () => null,
}));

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

const ORGANIZATION_STIX_ID = 'identity--4f1c2a7e-9b3d-5e61-a0c4-7d2f8e9b1a30';
const REPORT_STIX_ID = 'report--8b2c4d6e-1f3a-4b5c-9d7e-0a1b2c3d4e5f';

const SUPPLIER: Supplier = {
  id: '0193a0b4-0000-7000-8000-000000000001',
  name: 'Ledgerline',
  description: null,
  openctiOrganizationStixId: ORGANIZATION_STIX_ID,
  organizationName: 'Ledgerline Analytics',
};

const ANSWERS = {
  'integrations.getConnectorsStatus': { opencti: { url: 'https://opencti.example' } },
  'suppliers.getSupplierTargetingThreats': [],
};

describe('SupplierThreatIntelligenceTab', () => {
  it('should tell how to match a supplier matched to no organization, and read nothing', () => {
    const { calls } = renderWithTrpc(<SupplierThreatIntelligenceTab supplier={{ ...SUPPLIER, openctiOrganizationStixId: null, organizationName: null }} />, { answers: ANSWERS });

    expect(screen.getByText(/matched to no organization of the threat intelligence/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Match an organization' })).toBeTruthy();
    expect(calls.map((call) => call.path)).not.toContain('suppliers.getSupplierReports');
  });

  it('should name the organization and link it to OpenCTI', async () => {
    renderWithTrpc(<SupplierThreatIntelligenceTab supplier={SUPPLIER} />, { answers: { ...ANSWERS, 'suppliers.getSupplierReports': { available: true, reports: [] } } });

    expect(screen.getByText('Ledgerline Analytics')).toBeTruthy();
    expect(screen.getByText(ORGANIZATION_STIX_ID)).toBeTruthy();
    expect((await screen.findByRole('link', { name: /Open in OpenCTI/ })).getAttribute('href'))
      .toBe(`https://opencti.example/dashboard/id/${ORGANIZATION_STIX_ID}`);
  });

  it.each([
    ['OpenCTI could not be read', { available: false }],
    ['the call failed', FAILED],
  ])('should say the reports are unknown when %s, never that none names the organization', async (_case, answer) => {
    renderWithTrpc(<SupplierThreatIntelligenceTab supplier={SUPPLIER} />, { answers: { ...ANSWERS, 'suppliers.getSupplierReports': answer } });

    expect(await screen.findByText(/OpenCTI could not be read/)).toBeTruthy();
    expect(screen.queryByText(/No report you may read/)).toBeNull();
  });

  it('should list a report with its cited threats and a Source link to it in OpenCTI', async () => {
    renderWithTrpc(<SupplierThreatIntelligenceTab supplier={SUPPLIER} />, {
      answers: {
        ...ANSWERS,
        'suppliers.getSupplierReports': {
          available: true,
          reports: [{
            stixId: REPORT_STIX_ID,
            title: 'Glass Lantern targets payroll processors',
            publishedAt: '2026-11-20T00:00:00.000Z',
            authorName: 'CERT-EU',
            citedThreats: [{ stixId: 'intrusion-set--1', name: 'Glass Lantern' }, { stixId: 'campaign--2', name: 'Cobalt Meridian' }],
          }],
        },
      },
    });

    expect(await screen.findByText('Glass Lantern targets payroll processors')).toBeTruthy();
    expect(screen.getByText('Glass Lantern, Cobalt Meridian')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Report/ }).getAttribute('href')).toBe(`https://opencti.example/dashboard/id/${REPORT_STIX_ID}`);
  });
});
