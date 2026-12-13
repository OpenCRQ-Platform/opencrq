/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TooltipHintProvider } from '../../../components/shared/tooltip-hint';
import { LastSeenCell } from './last-seen-cell';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(cleanup);

const TESTED_AT = new Date('2026-09-10T12:00:00Z');

const renderCell = (props: Parameters<typeof LastSeenCell>[0]) => render(<TooltipHintProvider><LastSeenCell {...props} /></TooltipHintProvider>);

describe('LastSeenCell', () => {
  it('should show the date of a fresh finding, whatever its type', () => {
    renderCell({ lastEvaluatedAt: TESTED_AT, staleTest: null });

    expect(screen.getByText('Sep 10, 2026')).toBeTruthy();
    expect(screen.queryByText(/Last tested/)).toBeNull();
  });

  it('should show nothing to read for a finding never seen and not stale', () => {
    const { container } = renderCell({ lastEvaluatedAt: null, staleTest: null });

    expect(container.textContent).not.toContain('Last tested');
  });

  it('should read an expectation never tested as first seen, saying it was never tested and whether it still counts', () => {
    renderCell({ lastEvaluatedAt: null, staleTest: { since: TESTED_AT, days: 94, afterDays: 30, counts: false } });

    expect(screen.getByText('First seen 94 days ago')).toBeTruthy();
    expect(screen.queryByText(/Last tested/)).toBeNull();
    expect(screen.getByText('Never tested, first seen on Sep 10, 2026. No test for more than 30 days, the validity of a test result set in the settings: it no longer counts.')).toBeTruthy();
  });

  it('should say an expectation never tested still counts while no validity is set', () => {
    renderCell({ lastEvaluatedAt: null, staleTest: { since: TESTED_AT, days: 94, afterDays: 35, counts: true } });

    expect(screen.getByText('Never tested, first seen on Sep 10, 2026. No test for more than 35 days. It still counts: no validity of a test result is set in the settings.')).toBeTruthy();
  });

  it('should replace the date of a stale expectation by its age, saying it still counts while no validity is set', () => {
    renderCell({ lastEvaluatedAt: TESTED_AT, staleTest: { since: TESTED_AT, days: 94, afterDays: 35, counts: true } });

    expect(screen.getByText('Last tested 94 days ago')).toBeTruthy();
    expect(screen.queryByText('Sep 10, 2026')).toBeNull();
    expect(screen.getByText('Last tested on Sep 10, 2026. No test for more than 35 days. It still counts: no validity of a test result is set in the settings.')).toBeTruthy();
  });

  it('should say a stale expectation no longer counts past the tenant\'s validity', () => {
    renderCell({ lastEvaluatedAt: TESTED_AT, staleTest: { since: TESTED_AT, days: 94, afterDays: 60, counts: false } });

    expect(screen.getByText('Last tested on Sep 10, 2026. No test for more than 60 days, the validity of a test result set in the settings: it no longer counts.')).toBeTruthy();
  });
});
