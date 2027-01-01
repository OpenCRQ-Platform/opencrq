/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { formatDate } from '../../../utils';
import { ApplicableFindingsLifeline } from './applicable-findings-lifeline-card';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const series = [
  { day: '2026-09-01', count: 1 },
  { day: '2026-09-02', count: 1 },
  { day: '2026-09-03', count: 3 },
  { day: '2026-09-04', count: 2 },
];

describe('ApplicableFindingsLifeline', () => {
  it('should announce the mark the arrow keys move to', () => {
    render(
      <I18nProvider i18n={i18n}>
        <ApplicableFindingsLifeline series={series} isError={false} />
      </I18nProvider>,
    );
    const plot = screen.getByRole('group');

    fireEvent.focus(plot);
    expect(screen.getByRole('status').textContent).toBe(`${formatDate('2026-09-04')}, 2 applicable findings, −1 from 3.`);

    fireEvent.keyDown(plot, { key: 'ArrowLeft' });
    expect(screen.getByRole('status').textContent).toBe(`${formatDate('2026-09-03')}, 3 applicable findings, +2 from 1.`);
  });

  it('should draw the counts compact from a thousand and keep them exact in the tooltip and the announcement', async () => {
    const { container } = render(
      <I18nProvider i18n={i18n}>
        <ApplicableFindingsLifeline series={[{ day: '2026-09-01', count: 1034 }, { day: '2026-09-02', count: 2667 }]} isError={false} />
      </I18nProvider>,
    );

    expect(container.textContent).toContain(`2.7K+1.6Kapplicable findings · 1K on ${formatDate('2026-09-01')}`);
    for (const [compact, exact] of [['2.7K', '2,667'], ['+1.6K', '+1,633'], ['1K', '1,034']]) {
      const figure = screen.getByText(compact);
      fireEvent.focus(figure);
      expect((await screen.findByRole('tooltip')).textContent).toBe(exact);
      fireEvent.blur(figure);
    }

    expect(screen.getByLabelText(/from 1,034 on .* to 2,667 on /u)).toBeTruthy();
    fireEvent.focus(screen.getByRole('group'));
    expect(screen.getByRole('status').textContent).toBe(`${formatDate('2026-09-02')}, 2,667 applicable findings, +1,633 from 1,034.`);
  });

  it('should say the trend could not be loaded when the query failed', () => {
    render(
      <I18nProvider i18n={i18n}>
        <ApplicableFindingsLifeline series={undefined} isError />
      </I18nProvider>,
    );

    expect(screen.getByText('The applicable findings trend could not be loaded.')).toBeTruthy();
  });
});
