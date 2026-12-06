/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { MisconfigurationKind } from '@app/module/client';
import { formatDate } from '../../../utils';
import { TlsPqcVerdictCard } from './tls-pqc-verdict-card';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const CHECKED_AT = '2026-12-04T10:00:00.000Z';
const OPENAEV_URL = 'https://openaev.example.com';

interface TestOverrides {
  simulationId?: string | null,
  injectGone?: boolean,
  openaevAssetIsEndpoint?: boolean,
  openaevScenarioId?: string | null,
  controlPoint?: { id: string, name: string } | null,
  misconfigurationKinds?: Array<MisconfigurationKind> | null,
}

const test = (injectId: string, overrides: TestOverrides = {}) => ({
  injectId,
  simulationId: overrides.simulationId ?? null,
  openaevAssetId: 'asset-a',
  openaevTenantId: 'oa-tenant-1',
  openaevAssetIsEndpoint: overrides.openaevAssetIsEndpoint ?? true,
  injectGone: overrides.injectGone ?? false,
  openaevScenarioId: overrides.openaevScenarioId ?? null,
  controlPoint: overrides.controlPoint ?? null,
  misconfigurationKinds: overrides.misconfigurationKinds === undefined ? [] : overrides.misconfigurationKinds,
});

describe('TlsPqcVerdictCard', () => {
  it('shows the verdict, the date the check finished and that the check reported it', () => {
    render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={{ verdict: 'passed', source: 'trace', checkedAt: CHECKED_AT, ...test('inject-1') }} openaevUrl={OPENAEV_URL} /></I18nProvider>);

    expect(screen.getByText('Passed')).toBeTruthy();
    expect(screen.getByText(formatDate(CHECKED_AT))).toBeTruthy();
    expect(screen.getByText('Reported by the check for this asset')).toBeTruthy();
  });

  it('lists the history it is given, one row per test in the order given, never the raw test id', () => {
    const history = [
      { verdict: 'passed' as const, source: 'trace' as const, checkedAt: CHECKED_AT, ...test('inject-2') },
      { verdict: 'failed' as const, source: 'deduction' as const, checkedAt: '2026-11-20T10:00:00.000Z', ...test('inject-1', { injectGone: true }) },
    ];
    render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={history[0]} history={history} openaevUrl={OPENAEV_URL} /></I18nProvider>);

    expect(screen.getByText('History')).toBeTruthy();
    const table = within(screen.getByRole('table'));
    expect(table.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      'https://openaev.example.com/oa-tenant-1/admin/atomic_testings/inject-2/findings',
      'https://openaev.example.com/oa-tenant-1/admin/assets/endpoints/asset-a',
    ]);
    expect(table.queryByText(/^inject-\d$/)).toBeNull();
    expect(screen.getByText(formatDate('2026-11-20T10:00:00.000Z'))).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
  });

  it('links the verdict to the test that produced it, in the OpenAEV tenant it came from', () => {
    render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={{ verdict: 'failed', source: 'trace', checkedAt: CHECKED_AT, ...test('inject-1', { simulationId: 'simulation-1' }) }} openaevUrl={OPENAEV_URL} /></I18nProvider>);

    expect(screen.getByText('Open in OpenAEV').closest('a')?.getAttribute('href'))
      .toBe('https://openaev.example.com/oa-tenant-1/admin/simulations/simulation-1/injects/inject-1/findings');
  });

  it('opens the asset once a relaunch deleted the test, and says so', () => {
    render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={{ verdict: 'failed', source: 'trace', checkedAt: CHECKED_AT, ...test('inject-1', { injectGone: true }) }} openaevUrl={OPENAEV_URL} /></I18nProvider>);

    expect(screen.getByText('This test was relaunched since and no longer exists in OpenAEV.')).toBeTruthy();
    expect(screen.getByText('Open the asset in OpenAEV').closest('a')?.getAttribute('href')).toBe('https://openaev.example.com/oa-tenant-1/admin/assets/endpoints/asset-a');
  });

  it('names the control point or the one-off test behind each run, with the misconfigurations it found', () => {
    const history = [
      {
        verdict: 'failed' as const, source: 'trace' as const, checkedAt: CHECKED_AT,
        ...test('inject-2', { simulationId: 'simulation-1', openaevScenarioId: 'scenario-1', controlPoint: { id: 'point-1', name: 'Weekly check' }, misconfigurationKinds: ['legacy_protocol', 'no_hybrid_key_exchange'] }),
      },
      { verdict: 'passed' as const, source: 'trace' as const, checkedAt: '2026-11-20T10:00:00.000Z', ...test('inject-1') },
      { verdict: 'passed' as const, source: 'trace' as const, checkedAt: '2026-11-10T10:00:00.000Z', ...test('inject-0', { misconfigurationKinds: null }) },
    ];
    render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={history[0]} history={history} openaevUrl={OPENAEV_URL} /></I18nProvider>);

    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(within(rows[0]).getByText('Weekly check')).toBeTruthy();
    expect(within(rows[0]).getByText(': Legacy TLS protocol accepted, No hybrid post-quantum key exchange')).toBeTruthy();
    expect(within(rows[1]).getByText('One-off test')).toBeTruthy();
    expect(within(rows[1]).getByText('0')).toBeTruthy();
    expect(within(rows[2]).getByText('-')).toBeTruthy();
  });

  it('links the asset to its endpoint in OpenAEV, and only an endpoint', () => {
    const { unmount } = render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={{ verdict: 'passed', source: 'trace', checkedAt: CHECKED_AT, ...test('inject-1') }} openaevUrl={OPENAEV_URL} /></I18nProvider>);
    expect(screen.getByText('Open the endpoint in OpenAEV').closest('a')?.getAttribute('href')).toBe('https://openaev.example.com/oa-tenant-1/admin/assets/endpoints/asset-a');
    unmount();

    render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={{ verdict: 'passed', source: 'trace', checkedAt: CHECKED_AT, ...test('inject-1', { openaevAssetIsEndpoint: false }) }} openaevUrl={OPENAEV_URL} /></I18nProvider>);
    expect(screen.queryByText('Open the endpoint in OpenAEV')).toBeNull();
  });

  it('shows no history without one', () => {
    render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={{ verdict: 'passed', source: 'trace', checkedAt: CHECKED_AT, ...test('inject-1') }} openaevUrl={OPENAEV_URL} history={[]} /></I18nProvider>);

    expect(screen.queryByText('History')).toBeNull();
  });

  it('says a deduced verdict was deduced', () => {
    render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={{ verdict: 'failed', source: 'deduction', checkedAt: CHECKED_AT, ...test('inject-1') }} openaevUrl={OPENAEV_URL} /></I18nProvider>);

    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByText('Deduced from the check\'s targets and findings')).toBeTruthy();
  });
});
