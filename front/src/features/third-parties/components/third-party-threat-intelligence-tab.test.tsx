/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as TanstackRouter from '@tanstack/react-router';
import type { ThirdParty } from './third-party-types';
import { FAILED, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { ThirdPartyThreatIntelligenceTab } from './third-party-threat-intelligence-tab';

const { navigate } = vi.hoisted(() => ({
  navigate: vi.fn<(options: { to: string, params: (prev: Record<string, string>) => Record<string, string> }) => void>(),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<typeof TanstackRouter>(),
  useNavigate: () => navigate,
}));

vi.mock('./third-party-form-drawer', () => ({
  ThirdPartyFormDrawer: () => null,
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
  navigate.mockClear();
});

const ORGANIZATION_STIX_ID = 'identity--4f1c2a7e-9b3d-5e61-a0c4-7d2f8e9b1a30';
const REPORT_STIX_ID = 'report--8b2c4d6e-1f3a-4b5c-9d7e-0a1b2c3d4e5f';

const THIRD_PARTY: ThirdParty = {
  id: '0193a0b4-0000-7000-8000-000000000001',
  name: 'Ledgerline',
  description: null,
  relationship: 'provider',
  domains: [],
  openctiOrganizationStixId: ORGANIZATION_STIX_ID,
  organizationName: 'Ledgerline Analytics',
  hiddenEndpointCount: 0,
};

const RELATIONSHIP_STIX_ID = 'relationship--1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const OTHER_RELATIONSHIP_STIX_ID = 'relationship--6f5e4d3c-2b1a-4c9d-8e7f-a0b1c2d3e4f5';

const THREAT = {
  relationshipStixId: RELATIONSHIP_STIX_ID,
  threatStixId: 'intrusion-set--4f8a2c6e-1b9d-4e3a-8c7f-0a5b2d9e6c15',
  threatId: '01a24744-1b96-79d4-a2e1-6b9a1025afb6',
  threatName: 'Glass Lantern',
  threatType: 'intrusion-set',
  startAt: '2026-11-20T00:00:00.000Z',
  authorName: 'Northbridge Threat Research',
};

const ANSWERS = {
  'integrations.getConnectorsStatus': { opencti: { url: 'https://opencti.example' } },
  'thirdParties.getThirdPartyTargetingThreats': [],
};

describe('ThirdPartyThreatIntelligenceTab', () => {
  it('should tell how to match a third party matched to no organization, and read nothing', () => {
    const { calls } = renderWithTrpc(<ThirdPartyThreatIntelligenceTab thirdParty={{ ...THIRD_PARTY, openctiOrganizationStixId: null, organizationName: null }} />, { answers: ANSWERS });

    expect(screen.getByText(/matched to no organization of the threat intelligence/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Match an organization' })).toBeTruthy();
    expect(calls.map((call) => call.path)).not.toContain('thirdParties.getThirdPartyReports');
  });

  it('should name the organization and link it to OpenCTI', async () => {
    renderWithTrpc(<ThirdPartyThreatIntelligenceTab thirdParty={THIRD_PARTY} />, { answers: { ...ANSWERS, 'thirdParties.getThirdPartyReports': { available: true, reports: [], truncated: false } } });

    expect(screen.getByText('Ledgerline Analytics')).toBeTruthy();
    expect(screen.getByText(ORGANIZATION_STIX_ID)).toBeTruthy();
    expect((await screen.findByRole('link', { name: /Open in OpenCTI/ })).getAttribute('href'))
      .toBe(`https://opencti.example/dashboard/id/${ORGANIZATION_STIX_ID}`);
  });

  it.each([
    ['OpenCTI could not be read', { available: false, issue: 'unavailable' }],
    ['the call failed', FAILED],
  ])('should say the reports are unknown when %s, never that none names the organization', async (_case, answer) => {
    renderWithTrpc(<ThirdPartyThreatIntelligenceTab thirdParty={THIRD_PARTY} />, { answers: { ...ANSWERS, 'thirdParties.getThirdPartyReports': answer } });

    expect(await screen.findByText(/OpenCTI could not be read.*Try again later/)).toBeTruthy();
    expect(screen.queryByText(/No report you may read/)).toBeNull();
  });

  it.each([
    ['does not recognise the reader', 'no_account', /OpenCTI did not recognise you.*no account for your email, or it does not trust this platform's XTM One.*Ask an OpenCTI administrator/],
    ['is not linked to XTM One', 'not_linked', /OpenCTI is not linked to this platform's XTM One.*Ask an administrator/],
    ['cannot be asked because XTM One refuses this platform', 'platform_refused', /registration with XTM One is refused.*Ask an administrator/],
  ])('should say an administrator has to act, never to try again later, when OpenCTI %s', async (_case, issue, wording) => {
    renderWithTrpc(<ThirdPartyThreatIntelligenceTab thirdParty={THIRD_PARTY} />, { answers: { ...ANSWERS, 'thirdParties.getThirdPartyReports': { available: false, issue } } });

    expect(await screen.findByText(wording)).toBeTruthy();
    expect(screen.queryByText(/Try again later/)).toBeNull();
  });

  it('should open the OpenCRQ page of a threat OpenCRQ admitted, and link each targeting relationship to OpenCTI', async () => {
    renderWithTrpc(<ThirdPartyThreatIntelligenceTab thirdParty={THIRD_PARTY} />, {
      answers: {
        ...ANSWERS,
        'thirdParties.getThirdPartyReports': { available: true, reports: [], truncated: false },
        'thirdParties.getThirdPartyTargetingThreats': [
          { ...THREAT, relationshipStixId: RELATIONSHIP_STIX_ID },
          { ...THREAT, relationshipStixId: OTHER_RELATIONSHIP_STIX_ID, threatId: null, threatName: 'Cobalt Meridian', threatType: 'campaign' },
        ],
      },
    });

    fireEvent.click(await screen.findByText('Glass Lantern'));
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/$tenantId/{-$organizationId}/threat-center/threats/$threatId' }));
    expect(navigate.mock.calls[0]?.[0].params({ tenantId: 'tenant' })).toMatchObject({ tenantId: 'tenant', threatId: THREAT.threatId });

    navigate.mockClear();
    fireEvent.click(screen.getByText('Cobalt Meridian'));
    expect(navigate).not.toHaveBeenCalled();

    expect(screen.getAllByRole('link', { name: /Relationship/ }).map((link) => link.getAttribute('href'))).toEqual([
      `https://opencti.example/dashboard/id/${RELATIONSHIP_STIX_ID}`,
      `https://opencti.example/dashboard/id/${OTHER_RELATIONSHIP_STIX_ID}`,
    ]);
  });

  it('should say only the latest reports are listed when OpenCTI holds more', async () => {
    renderWithTrpc(<ThirdPartyThreatIntelligenceTab thirdParty={THIRD_PARTY} />, {
      answers: {
        ...ANSWERS,
        'thirdParties.getThirdPartyReports': { available: true, truncated: true, reports: [{ stixId: REPORT_STIX_ID, title: 'Latest report', publishedAt: null, authorName: null, citedThreats: [] }] },
      },
    });

    expect(await screen.findByText(/these are the 1 latest published/)).toBeTruthy();
  });

  it('should list a report with its cited threats and a Source link to it in OpenCTI', async () => {
    renderWithTrpc(<ThirdPartyThreatIntelligenceTab thirdParty={THIRD_PARTY} />, {
      answers: {
        ...ANSWERS,
        'thirdParties.getThirdPartyReports': {
          available: true,
          truncated: false,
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
