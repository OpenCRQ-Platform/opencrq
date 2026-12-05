/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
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

describe('TlsPqcVerdictCard', () => {
  it('shows the verdict, the date the check finished and that the check reported it', () => {
    render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={{ verdict: 'passed', source: 'trace', checkedAt: CHECKED_AT }} /></I18nProvider>);

    expect(screen.getByText('Passed')).toBeTruthy();
    expect(screen.getByText(formatDate(CHECKED_AT))).toBeTruthy();
    expect(screen.getByText('Reported by the check for this asset')).toBeTruthy();
  });

  it('says a deduced verdict was deduced', () => {
    render(<I18nProvider i18n={i18n}><TlsPqcVerdictCard reading={{ verdict: 'failed', source: 'deduction', checkedAt: CHECKED_AT }} /></I18nProvider>);

    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByText('Deduced from the check\'s targets and findings')).toBeTruthy();
  });
});
