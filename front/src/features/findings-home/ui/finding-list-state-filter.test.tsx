/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FindingListStateFilter } from './finding-list-state-filter';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(cleanup);

const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider i18n={i18n}>{children}</I18nProvider>;

const COUNTS = { applicable: 2, passed: 5, resolved: 4, set_aside: 1 };

const openMenu = async (canPass?: boolean) => {
  const onChange = vi.fn();
  render(<FindingListStateFilter value={['applicable']} counts={COUNTS} canPass={canPass} onChange={onChange} />, { wrapper });
  fireEvent.keyDown(screen.getByRole('button', { name: /^State/ }), { key: 'Enter' });
  return { onChange, passed: await screen.findByRole('menuitemcheckbox', { name: /^Passed/ }) };
};

describe('FindingListStateFilter', () => {
  it('should offer Passed with its count while the type can pass', async () => {
    const { onChange, passed } = await openMenu();

    expect(passed.getAttribute('aria-disabled')).toBeNull();
    expect(passed.textContent).toContain('(5)');
    expect(screen.queryByText('Only an expectation passes')).toBeNull();
    fireEvent.click(passed);
    expect(onChange).toHaveBeenCalledWith(['applicable', 'passed']);
  });

  it('should keep Passed in its place, greyed and not choosable, under a type that cannot pass', async () => {
    const { onChange, passed } = await openMenu(false);

    expect(passed.getAttribute('aria-disabled')).toBe('true');
    expect(passed.textContent).toContain('Only an expectation passes');
    expect(passed.textContent).not.toContain('(5)');
    expect(screen.getAllByRole('menuitemcheckbox').map((item) => /^(Applicable|Passed|Resolved|Set aside)/.exec(item.textContent ?? '')?.[1])).toEqual(['Applicable', 'Passed', 'Resolved', 'Set aside']);
    fireEvent.click(passed);
    expect(onChange).not.toHaveBeenCalled();
  });
});
