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

const COUNTS = { applicable: 2, undetermined: 1, passed: 5, resolved: 4, set_aside: 1 };

const openMenu = async (type?: 'all' | 'vulnerability' | 'misconfiguration' | 'attack_simulation' | 'compliance_check') => {
  const onChange = vi.fn();
  render(<FindingListStateFilter value={['applicable']} counts={COUNTS} type={type} onChange={onChange} />, { wrapper });
  fireEvent.keyDown(screen.getByRole('button', { name: /^State/ }), { key: 'Enter' });
  return { onChange, passed: await screen.findByRole('menuitemcheckbox', { name: /^Passed/ }) };
};

describe('FindingListStateFilter', () => {
  it('should offer Passed with its count while the type can pass', async () => {
    const { onChange, passed } = await openMenu();

    expect(passed.getAttribute('aria-disabled')).toBeNull();
    expect(passed.textContent).toContain('(5)');
    expect(screen.queryByText('Only an attack simulation or a compliance check passes')).toBeNull();
    fireEvent.click(passed);
    expect(onChange).toHaveBeenCalledWith(['applicable', 'passed']);
  });

  it('should keep Passed in its place, greyed and not choosable, under a type that cannot pass', async () => {
    const { onChange, passed } = await openMenu('vulnerability');

    expect(passed.getAttribute('aria-disabled')).toBe('true');
    expect(passed.textContent).toContain('Only an attack simulation or a compliance check passes');
    expect(passed.textContent).not.toContain('(5)');
    expect(screen.getAllByRole('menuitemcheckbox').map((item) => /^(Applicable|Undetermined, to check|Passed|Resolved|Set aside)/.exec(item.textContent ?? '')?.[1])).toEqual(['Applicable', 'Undetermined, to check', 'Passed', 'Resolved', 'Set aside']);
    fireEvent.click(passed);
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ['attack_simulation', 'Failed'],
    ['misconfiguration', 'Applicable'],
    ['vulnerability', 'Applicable'],
    ['all', 'Applicable or failed'],
    [undefined, 'Applicable or failed'],
  ] as const)('should word its first state after the type %s as %s, in the menu and on the pill, and toggle the same state', async (type, label) => {
    const { onChange } = await openMenu(type);

    const first = screen.getAllByRole('menuitemcheckbox')[0];
    expect(first.textContent).toBe(`${label}(2)`);
    expect(screen.getByRole('button', { name: new RegExp(`^State.*${label}`), hidden: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^Resolved/ }));
    expect(onChange).toHaveBeenCalledWith(['applicable', 'resolved']);
  });
});
