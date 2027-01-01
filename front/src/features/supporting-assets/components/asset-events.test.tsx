/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PostureHistoryLine } from '../posture-lifeline-utils';
import { FAILED, renderWithTrpc } from '../../../providers/trpc-test-harness';
import { AssetEvents } from './asset-events';

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<object>(),
  Link: ({ params, children }: { params: { evidenceId: string }, children: ReactNode }) => (
    <a href={`/findings/${params.evidenceId}`}>{children}</a>
  ),
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const DAY_MS = 86_400_000;
const daysAgo = (days: number): string => new Date(Date.now() - days * DAY_MS).toISOString();

const cause = (evidenceId: string, exploitability: number, change: NonNullable<PostureHistoryLine['cause']>['change']): PostureHistoryLine['cause'] => ({
  worstFinding: { evidenceId, name: `CVE-2026-000${evidenceId}` },
  worstExploitability: exploitability,
  countsByBand: { critical: 0, high: 0, medium: 1, low: 1 },
  change,
});

const renderWith = (answer: Array<PostureHistoryLine> | typeof FAILED) => {
  renderWithTrpc(<AssetEvents tenantId="tenant" supportingAssetId="asset" />, {
    answers: { 'findingScore.getAssetPostureHistory': answer },
  });
};

describe('AssetEvents', () => {
  it('should list each change newest first, a lost and a first posture as rows of their own', async () => {
    renderWith([
      { at: daysAgo(40), score: 48, cause: cause('1', 51, { kind: 'first' }) },
      { at: daysAgo(30), score: null, cause: null },
      { at: daysAgo(20), score: 55, cause: cause('2', 44, { kind: 'regained' }) },
      { at: daysAgo(10), score: 58, cause: cause('3', 41, { kind: 'resolved', resolvedName: 'CVE-2026-0002' }) },
    ]);

    const rows = (await screen.findAllByRole('row')).map((row) => row.textContent).filter((text) => text !== '');
    expect(rows[0]).toContain('Posture changed from 55 to 58.');
    expect(rows[0]).toContain('+3 pts');
    expect(rows[0]).toContain('CVE-2026-0002 no longer applies. Worst finding: CVE-2026-0003, exploitability 41.');
    expect(rows[1]).toContain('Posture regained at 55.');
    expect(rows[2]).toContain('Posture lost.');
    expect(rows[2]).toContain('No applicable finding left: CVE-2026-0001 no longer applies.');
    expect(rows[3]).toContain('First posture: 48.');
    expect(rows[3]).toContain('Worst finding: CVE-2026-0001, exploitability 51.');
  });

  it('should keep the date at a fixed width, give the event the rest, and give a long cause whole in the tooltip', async () => {
    renderWith([
      { at: daysAgo(20), score: 55, cause: cause('2', 44, { kind: 'first' }) },
      { at: daysAgo(10), score: 58, cause: cause('3', 41, { kind: 'resolved', resolvedName: 'CVE-2026-0002' }) },
    ]);

    const sentence = 'CVE-2026-0002 no longer applies. Worst finding: CVE-2026-0003, exploitability 41.';
    const detail = await screen.findByText(sentence);
    const widths = [...detail.closest('tr')?.querySelectorAll('td') ?? []].map((cell) => cell.style.width);
    expect(detail.closest('table')?.parentElement?.closest('[class*="table-fixed"]')).not.toBeNull();
    expect(widths).toEqual(['', '180px']);
    expect(detail.classList.contains('truncate')).toBe(true);

    await userEvent.hover(detail);
    expect((await screen.findByRole('tooltip')).textContent).toBe(sentence);

    await userEvent.click(detail);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('should open a change with the posture before and after, and each finding in cause linked to its page', async () => {
    renderWith([
      { at: daysAgo(20), score: 55, cause: cause('2', 44, { kind: 'first' }) },
      { at: daysAgo(10), score: 58, cause: cause('3', 41, { kind: 'resolved', resolvedName: 'CVE-2026-0002' }) },
    ]);

    fireEvent.click(await screen.findByText('Posture changed from 55 to 58.'));
    const drawer = screen.getByRole('dialog');

    expect(within(drawer).getByText('Before')).toBeTruthy();
    expect(within(drawer).getByText('After')).toBeTruthy();
    expect(drawer.textContent).toContain('Set by CVE-2026-0002, the worst of 2 applicable findings.');
    expect(drawer.textContent).toContain('Set by CVE-2026-0003, the worst of 2 applicable findings.');
    expect(within(drawer).getByRole('link', { name: 'CVE-2026-0002' }).getAttribute('href')).toBe('/findings/2');
    expect(within(drawer).getByRole('link', { name: 'CVE-2026-0003' }).getAttribute('href')).toBe('/findings/3');
    expect(within(drawer).getByText('No longer applies')).toBeTruthy();
    expect(within(drawer).getByText('New worst')).toBeTruthy();
  });

  it('should say in the drawer of a lost posture what its row says: the finding no longer applies', async () => {
    renderWith([
      { at: daysAgo(20), score: 56, cause: cause('1', 44, { kind: 'first' }) },
      { at: daysAgo(10), score: null, cause: null },
    ]);

    expect(await screen.findByText('No applicable finding left: CVE-2026-0001 no longer applies.')).toBeTruthy();
    fireEvent.click(screen.getByText('Posture lost.'));
    const drawer = screen.getByRole('dialog');

    expect(within(drawer).getByRole('link', { name: 'CVE-2026-0001' })).toBeTruthy();
    expect(within(drawer).getByText('No longer applies')).toBeTruthy();
    expect(within(drawer).queryByText('Resolved')).toBeNull();
  });

  it('should draw counts compact from a thousand in the row and the drawer, with the exact figures in the tooltip', async () => {
    const withCritical = (critical: number, change: NonNullable<PostureHistoryLine['cause']>['change']): PostureHistoryLine['cause'] => ({
      worstFinding: { evidenceId: '1', name: 'CVE-2026-0001' },
      worstExploitability: 60,
      countsByBand: { critical, high: 234, medium: 0, low: 0 },
      change,
    });
    renderWith([
      { at: daysAgo(20), score: 35, cause: withCritical(1_000, { kind: 'first' }) },
      { at: daysAgo(10), score: 20, cause: withCritical(1_333, { kind: 'tail', fromApplicable: 1_234, toApplicable: 1_567 }) },
    ]);
    const expectTooltipOnFocus = async (text: HTMLElement, exact: string) => {
      act(() => text.focus());
      expect(document.activeElement).toBe(text);
      expect((await screen.findByRole('tooltip')).textContent).toBe(exact);
      act(() => text.blur());
      await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    };

    const detail = await screen.findByText('Applicable findings: 1.2K → 1.6K. Worst finding: CVE-2026-0001, exploitability 60.');
    const exactDetail = 'Applicable findings: 1,234 → 1,567. Worst finding: CVE-2026-0001, exploitability 60.';
    await userEvent.hover(detail);
    expect((await screen.findByRole('tooltip')).textContent).toBe(exactDetail);
    await userEvent.unhover(detail);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    await expectTooltipOnFocus(detail, exactDetail);
    expect(screen.getByText('Worst finding: CVE-2026-0001, exploitability 60.').getAttribute('tabindex')).toBeNull();

    fireEvent.click(detail);
    const drawer = screen.getByRole('dialog');
    expect(drawer.textContent).toContain('Set by CVE-2026-0001, the worst of 1.2K applicable findings.');
    expect(drawer.textContent).toContain('Set by CVE-2026-0001, the worst of 1.6K applicable findings.');
    await expectTooltipOnFocus(within(drawer).getByText('1.2K'), '1,234');
    await expectTooltipOnFocus(within(drawer).getByText('1.6K'), '1,567');
  });

  it('should open a first posture with no before', async () => {
    renderWith([{ at: daysAgo(10), score: 48, cause: cause('1', 51, { kind: 'first' }) }]);

    fireEvent.click(await screen.findByText('First posture: 48.'));

    expect(within(screen.getByRole('dialog')).queryByText('Before')).toBeNull();
  });

  it('should say there is no history for an asset with no journal line', async () => {
    renderWith([]);

    expect(await screen.findByText('No history yet.')).toBeTruthy();
  });

  it('should say the history could not be loaded rather than that there is none', async () => {
    renderWith(FAILED);

    expect(await screen.findByText('The posture history could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('No history yet.')).toBeNull();
  });
});
