/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithTrpc } from '../../../providers/trpc-test-harness';
import { FindingCounterparts } from './finding-counterparts';

vi.mock('../../../hooks/utils/use-has-manage-security', () => ({ useHasManageSecurity: () => false }));

const CVE = 'CVE-2026-122852';
const FINDING_URL = 'https://xtm.example/ctem/findings/f-1';
const caseOf = (id: string, title: string) => ({ id, title, state: 'open', url: `https://xtm.example/ctem/cases/${id}` });
const BOTH = [
  { product: 'opencti', connected: true, url: 'https://opencti.example' },
  { product: 'openaev', connected: true, url: 'https://openaev.example' },
];
const OPENAEV = {
  key: CVE, product: 'openaev', objectId: 'v1', objectType: 'Vulnerability', objectName: CVE, objectUrl: 'https://openaev.example/v/v1', facts: [],
};

const renderCounterparts = (findingLinks: unknown, counterparts: Array<unknown> = []) => renderWithTrpc(
  <FindingCounterparts evidenceId="e-1" kind="VULNERABILITY" objectKey={CVE} />,
  { answers: { 'xtm.findingLinks': findingLinks, 'xtm.connections': BOTH, 'xtm.counterparts': { counterparts, unavailable: [] } } },
);

const openSurface = async () => {
  fireEvent.click(await screen.findByTestId('xtm-emblem'));
  return screen.findByTestId('xtm-surface');
};

beforeAll(() => i18n.load('en', {}));
beforeEach(() => i18n.activate('en'));
afterEach(() => cleanup());

describe('FindingCounterparts', () => {
  it('is the icon-only counterpart emblem, never a text button', async () => {
    const { container } = renderCounterparts({ findingUrl: FINDING_URL, cases: [] });
    const emblem = await screen.findByTestId('xtm-emblem');
    expect(emblem.getAttribute('data-found')).toBe('1');
    expect(container.textContent).toBe('');
    expect(screen.queryByRole('link', { name: 'Open in XTM One' })).toBeNull();
  });

  it('opens the XTM One finding and every case it joined from the surface, in new tabs', async () => {
    renderCounterparts({ findingUrl: FINDING_URL, cases: [caseOf('c-1', 'Patch AML'), caseOf('c-2', 'Rotate keys')] });
    const surface = await openSurface();
    const xtmOne = within(surface).getByTestId('xtm-section-xtmone');
    expect(xtmOne.getAttribute('data-status')).toBe('found');
    const open = within(xtmOne).getByRole('link', { name: 'Open in XTM One' });
    expect(open.getAttribute('href')).toBe(FINDING_URL);
    expect(open.getAttribute('target')).toBe('_blank');
    const cases = within(xtmOne).getByRole('list', { name: '2 cases' });
    const links = within(cases).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Patch AML', 'Rotate keys']);
    expect(links[1].getAttribute('href')).toBe('https://xtm.example/ctem/cases/c-2');
  });

  it('shows OpenAEV found when the same CVE is there', async () => {
    renderCounterparts({ findingUrl: FINDING_URL, cases: [] }, [OPENAEV]);
    const surface = await openSurface();
    expect(within(surface).getByTestId('xtm-section-openaev').getAttribute('data-status')).toBe('found');
    expect(within(surface).getByRole('link', { name: 'Open in OpenAEV' }).getAttribute('href')).toBe('https://openaev.example/v/v1');
  });

  it('leaves XTM One out for a finding no XTM One source reports', async () => {
    renderCounterparts(null, [OPENAEV]);
    const surface = await openSurface();
    expect(within(surface).queryByTestId('xtm-section-xtmone')).toBeNull();
  });

  it('shows a cut case title whole in a tooltip, and a title that fits without one', async () => {
    const longTitle = 'Patch the externally reachable AML screening gateway before the quarterly review';
    const scrollWidth = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(618);
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(296);
    try {
      renderCounterparts({ findingUrl: FINDING_URL, cases: [caseOf('c-1', longTitle)] });
      const surface = await openSurface();
      const link = within(surface).getByTestId('xtm-section-link');
      await vi.waitFor(() => expect(link.getAttribute('data-cut')).toBe('true'));
      expect(link.closest('[data-state]')).toBeTruthy();
      expect(link.textContent).toBe(longTitle);
    } finally {
      scrollWidth.mockRestore();
      clientWidth.mockRestore();
    }
    cleanup();
    renderCounterparts({ findingUrl: FINDING_URL, cases: [caseOf('c-2', 'Rotate keys')] });
    const surface = await openSurface();
    const link = within(surface).getByTestId('xtm-section-link');
    expect(link.getAttribute('data-cut')).toBe('false');
    expect(link.hasAttribute('data-state')).toBe(false);
  });
});
