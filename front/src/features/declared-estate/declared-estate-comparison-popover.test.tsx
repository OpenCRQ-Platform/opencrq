/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DeclaredEstateComparisonChart } from './declared-estate-utils';
import { DeclaredEstateComparisonPopover } from './declared-estate-comparison-popover';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
  vi.stubGlobal('ResizeObserver', class {
    observe = () => undefined;
    unobserve = () => undefined;
    disconnect = () => undefined;
  });
});

afterEach(cleanup);

afterAll(() => {
  vi.unstubAllGlobals();
});

const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider i18n={i18n}>{children}</I18nProvider>;

const chart: DeclaredEstateComparisonChart = {
  rows: [
    { category: 'host', measured: 12, bounds: null, partial: false },
    { category: 'identity', measured: 8, bounds: null, partial: false },
  ],
  largest: 12,
  declares: false,
};

const trigger = () => screen.getByRole('button', { name: 'Assets per category' });

describe('DeclaredEstateComparisonPopover', () => {
  it('should keep the chart off the page until its button is pressed', () => {
    render(<DeclaredEstateComparisonPopover chart={chart} declaredAt={null} />, { wrapper });

    expect(screen.queryByRole('list')).toBeNull();

    fireEvent.click(trigger());
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('should take the focus on its panel when it opens, not on a bar', () => {
    render(<DeclaredEstateComparisonPopover chart={chart} declaredAt={null} />, { wrapper });

    fireEvent.click(trigger());
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Assets per category' }));
  });

  it('should close on a single Escape after a mouse open', async () => {
    const user = userEvent.setup();
    render(<DeclaredEstateComparisonPopover chart={chart} declaredAt={null} />, { wrapper });

    await user.click(trigger());
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('list')).toBeNull());
  });

  it('should close on a single Escape after a keyboard open, and give the focus back to its button', async () => {
    const user = userEvent.setup();
    render(<DeclaredEstateComparisonPopover chart={chart} declaredAt={null} />, { wrapper });

    await user.tab();
    expect(document.activeElement).toBe(trigger());
    await user.keyboard('{Enter}');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('list')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
  });

  it('should close before handing over to the estimate', () => {
    const onEstimate = vi.fn();
    render(<DeclaredEstateComparisonPopover chart={chart} declaredAt={null} onEstimate={onEstimate} />, { wrapper });

    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole('button', { name: 'Estimate my estate' }));

    expect(onEstimate).toHaveBeenCalledOnce();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
