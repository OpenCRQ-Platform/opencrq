/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render as renderPlain, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FindingDescriptionCard } from './finding-description-card';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const render = (ui: ReactElement) => renderPlain(<I18nProvider i18n={i18n}>{ui}</I18nProvider>);

afterEach(() => {
  cleanup();
});

describe('FindingDescriptionCard', () => {
  it('lists one description per source with its mark and the tool behind it', () => {
    const { container } = render(
      <FindingDescriptionCard
        description={null}
        descriptions={[
          { source: 'xtm_one', subSource: 'wiz', description: 'Anyone can read the bucket.' },
          { source: 'xtm_one', subSource: 'github', description: 'The repository is public.' },
        ]}
      />,
    );

    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Anyone can read the bucket.'),
      expect.stringContaining('The repository is public.'),
    ]);
    expect(container.textContent).toContain('wiz');
    expect(container.textContent).toContain('github');
  });

  it('keeps the finding\'s own text above what the sources said', () => {
    render(
      <FindingDescriptionCard
        description="A race condition in the signal handler."
        descriptions={[{ source: 'xtm_one', subSource: 'wiz', description: 'OpenSSH is exposed.' }]}
      />,
    );

    expect(screen.getByText('A race condition in the signal handler.')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('keeps the text it was given when no source sent a description', () => {
    render(<FindingDescriptionCard description="Remote code execution." descriptions={[]} />);

    expect(screen.getByText('Remote code execution.')).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('says none was ingested when there is nothing to show', () => {
    render(<FindingDescriptionCard description={null} descriptions={[]} />);

    expect(screen.getByText('No description has been ingested for this CVE.')).toBeTruthy();
  });
});
