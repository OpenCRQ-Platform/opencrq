/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { ObservationDrawer } from './observation-drawer';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

type Observation = ComponentProps<typeof ObservationDrawer>['observation'];

const observation = (overrides: Partial<Observation> = {}): Observation => ({
  id: '0193f6c0-0000-7000-8000-000000000001',
  origin: 'xtm_one',
  source: 'xtm_one',
  subSource: 'wiz',
  scope: 'wiz',
  metadata: [],
  status: 'open',
  result: null,
  observedAt: '2026-12-17T19:39:00Z',
  evaluatedAt: null,
  staleTest: null,
  sourceFindingId: 'xtm_one:wiz:42',
  link: 'https://app.wiz.io/issues/42',
  campaign: null,
  tags: [],
  techniques: [],
  standards: [],
  firstReceivedAt: '2026-12-16T18:02:00Z',
  lastReceivedAt: '2026-12-17T19:39:00Z',
  evidence: null,
  description: 'The gateway still negotiates TLS 1.0 and TLS 1.1.',
  reportedSeverity: 'HIGH',
  severityLevel: 'high',
  cvssScore: null,
  remediation: 'Set the SSL policy to AppGwSslPolicy20220101S or newer.',
  cweIds: ['CWE-326'],
  installedVersion: null,
  fixedVersion: null,
  fixAvailable: null,
  software: [],
  checks: [],
  ...overrides,
});

const journal = {
  items: [
    { id: 'l3', field: 'status', before: 'withdrawn', after: 'open', observedAt: '2026-12-17T19:39:00Z', recordedAt: '2026-12-17T19:39:00Z', handedOverFrom: null, userId: 'u1', userName: 'Platform Admin', serviceAccountId: null, serviceAccountName: null },
    { id: 'l2', field: 'reason', before: 'Reported by wiz through XTM One', after: 'Withdrawn by XTM One', observedAt: '2026-12-17T19:38:00Z', recordedAt: '2026-12-17T19:38:00Z', handedOverFrom: null, userId: 'u1', userName: 'Platform Admin', serviceAccountId: null, serviceAccountName: null },
    { id: 'l1', field: null, before: null, after: null, observedAt: '2026-12-16T18:02:00Z', recordedAt: '2026-12-16T18:02:00Z', handedOverFrom: null, userId: 'u1', userName: 'Platform Admin', serviceAccountId: null, serviceAccountName: null },
  ],
  total: 3,
  page: 1,
  limit: 500,
};

const renderDrawer = (subject: Observation, findingKind: ComponentProps<typeof ObservationDrawer>['findingKind'] = 'misconfiguration', attackCell: ComponentProps<typeof ObservationDrawer>['attackCell'] = null) =>
  renderWithTrpc(
    <ObservationDrawer observation={subject} findingKind={findingKind} attackCell={attackCell} findingTitle="Application gateway accepts TLS 1.0 and 1.1 on acme-edge-appgw" onClose={() => {}} />,
    { answers: { 'supportingAssets.listObservationJournal': journal } },
  );

describe('ObservationDrawer', () => {
  it('names the source, its status, its tool and finding, and opens the link the source sent', () => {
    renderDrawer(observation());

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('XTM One')).toBeTruthy();
    expect(within(dialog).getByText('Open')).toBeTruthy();
    expect(within(dialog).getByText('wiz · Application gateway accepts TLS 1.0 and 1.1 on acme-edge-appgw')).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: /Open in wiz/ }).getAttribute('href')).toBe('https://app.wiz.io/issues/42');
  });

  it('shows what the source says and nothing it never sent', () => {
    renderDrawer(observation());

    expect(screen.getByText('The gateway still negotiates TLS 1.0 and TLS 1.1.')).toBeTruthy();
    expect(screen.getByText('CWE-326')).toBeTruthy();
    expect(screen.getByText('High')).toBeTruthy();
    expect(screen.getByText('Last received')).toBeTruthy();
    expect(screen.queryByText('Installed version')).toBeNull();
    expect(screen.queryByText('Campaign')).toBeNull();
    expect(screen.queryByText('Metadata')).toBeNull();
    expect(screen.queryByText('What was tested')).toBeNull();
  });

  it('lists the history newest first, each line with the account that wrote it, leaving out what OpenCRQ worded', async () => {
    const { calls } = renderDrawer(observation());

    await waitFor(() => expect(screen.getAllByText('Platform Admin')).toHaveLength(2));
    expect(screen.getAllByText('First received')).toHaveLength(2);
    expect(calls).toContainEqual(expect.objectContaining({ path: 'supportingAssets.listObservationJournal', input: expect.objectContaining({ newestFirst: true }) }));
    expect(screen.queryByText('Withdrawn by XTM One')).toBeNull();
    expect(screen.getByText('Withdrawn')).toBeTruthy();
  });

  it('shows an attack by the cell it tests, its campaign, metadata and tags, and reads its date as the last test', () => {
    renderDrawer(observation({
      origin: 'connector',
      source: 'openaev',
      subSource: null,
      result: 'fail',
      campaign: 'Credential theft: Mimikatz',
      evaluatedAt: '2026-12-16T10:21:00Z',
      evidence: 'Credentials dumped from LSASS, no block.',
      tags: ['tier0'],
      metadata: [{ label: 'Agent', value: 'dc01-agent-2', type: 'text' }],
      description: null,
      reportedSeverity: null,
      severityLevel: null,
      remediation: null,
      cweIds: [],
    }), 'attack_simulation', {
      controlId: '0193f6c0-0000-7000-8000-0000000000aa',
      controlExternalId: 'EDR',
      controlName: 'Endpoint detection and response',
      function: 'prevent',
      techniqueExternalId: 'T1003.001',
      techniqueName: 'LSASS Memory',
      procedureName: 'Mimikatz sekurlsa::logonpasswords',
    });

    expect(screen.getByText('What was tested')).toBeTruthy();
    expect(screen.getByText('T1003.001 LSASS Memory')).toBeTruthy();
    expect(screen.getByText('Prevention')).toBeTruthy();
    expect(screen.getByText('Credential theft: Mimikatz')).toBeTruthy();
    expect(screen.getByText('Credentials dumped from LSASS, no block.')).toBeTruthy();
    expect(screen.getByText('tier0')).toBeTruthy();
    expect(screen.getByText('dc01-agent-2')).toBeTruthy();
    expect(screen.getByText('Last test')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open in OpenAEV/ }).getAttribute('href')).toBe('https://app.wiz.io/issues/42');
  });

  it('shows the controls a compliance check credits and the standards it covers', () => {
    renderDrawer(observation({
      origin: 'connector',
      source: 'openaev',
      subSource: 'tls-pqc',
      result: 'warning',
      checks: [{ controlId: '0193f6c0-0000-7000-8000-0000000000bb', controlExternalId: 'DIT-PQC', controlName: 'Post-quantum TLS', reach: 0.8 }],
      standards: [{ name: 'CIS', id: '9.1.1', version: '1.0.0' }],
    }), 'compliance_check');

    expect(screen.getByText('Controls it checks')).toBeTruthy();
    expect(screen.getByText('DIT-PQC Post-quantum TLS')).toBeTruthy();
    expect(screen.getByText('80%')).toBeTruthy();
    expect(screen.getByText('CIS')).toBeTruthy();
    expect(screen.getByText('9.1.1')).toBeTruthy();
    expect(screen.getAllByText('Undetermined').length).toBeGreaterThan(0);
  });

  it('offers no link when the source sent none', () => {
    renderDrawer(observation({ link: null }));

    expect(screen.queryByRole('link', { name: /Open in/ })).toBeNull();
  });
});
