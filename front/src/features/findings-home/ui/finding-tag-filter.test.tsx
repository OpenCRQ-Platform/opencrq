/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FindingTagFilter } from './finding-tag-filter';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(cleanup);

const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider i18n={i18n}>{children}</I18nProvider>;

const COUNTS = [{ tag: 'pci', findingCount: 4 }, { tag: 'crown-jewels', findingCount: 2 }];

const openMenu = async (value: Array<string>, tagCounts: typeof COUNTS | undefined = COUNTS) => {
  const onChange = vi.fn();
  render(<FindingTagFilter value={value} tagCounts={tagCounts} onChange={onChange} />, { wrapper });
  fireEvent.keyDown(screen.getByRole('button', { name: /^Tags/ }), { key: 'Enter' });
  await screen.findByRole('searchbox');
  return onChange;
};

describe('FindingTagFilter', () => {
  it('should list every tag with the findings it holds and add the one chosen to the others', async () => {
    const onChange = await openMenu(['crown-jewels']);

    expect(screen.getAllByRole('menuitemcheckbox').map((item) => item.textContent)).toEqual(['pci(4)', 'crown-jewels(2)']);
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^pci/ }));
    expect(onChange).toHaveBeenCalledWith(['crown-jewels', 'pci']);
  });

  it('should narrow the tags to the search, accents and case aside', async () => {
    await openMenu([]);

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'CROWN' } });

    expect(screen.getAllByRole('menuitemcheckbox').map((item) => item.textContent)).toEqual(['crown-jewels(2)']);
  });

  it('should say no tag matches a search that names none', async () => {
    await openMenu([]);

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });

    expect(screen.getByText('No tag matches.')).toBeTruthy();
  });

  it('should keep a chosen tag no finding carries anymore listed, so it can be lifted', async () => {
    const onChange = await openMenu(['retired-tag']);

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^retired-tag/ }));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('should not claim a tag is missing while the counts load', async () => {
    await openMenu([], undefined);

    expect(screen.queryByText('No tag matches.')).toBeNull();
  });
});
