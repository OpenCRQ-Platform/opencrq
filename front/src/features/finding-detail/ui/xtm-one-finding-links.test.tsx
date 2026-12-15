/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { XtmOneFindingLinks } from './xtm-one-finding-links';

const answer = vi.hoisted((): { current: unknown } => ({ current: null }));

vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useQuery: () => ({ data: answer.current }),
}));

vi.mock('../../../lib', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTRPC: () => ({ xtm: { findingLinks: { queryOptions: () => ({}) } } }),
}));

const FINDING_URL = 'https://xtm.example/ctem/findings/f-1';
const caseOf = (id: string, title: string) => ({ id, title, state: 'open', url: `https://xtm.example/ctem/cases/${id}` });

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
  answer.current = null;
});

describe('XtmOneFindingLinks', () => {
  it('renders nothing for a finding no XTM One source reports', () => {
    answer.current = null;
    const { container } = render(<XtmOneFindingLinks evidenceId="e-1" />);
    expect(container.innerHTML).toBe('');
  });

  it('is one link to the XTM One finding page when the finding joined no case', () => {
    answer.current = { findingUrl: FINDING_URL, cases: [] };
    render(<XtmOneFindingLinks evidenceId="e-1" />);
    const link = screen.getByRole('link', { name: 'Open in XTM One' });
    expect(link.getAttribute('href')).toBe(FINDING_URL);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.querySelectorAll('svg')).toHaveLength(1);
  });

  it('is one menu named by its visible label, holding the finding page and every case', async () => {
    answer.current = { findingUrl: FINDING_URL, cases: [caseOf('c-1', 'Patch AML'), caseOf('c-2', 'Rotate keys')] };
    render(<XtmOneFindingLinks evidenceId="e-1" />);
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Open in XTM One' });
    expect(trigger.querySelectorAll('svg')).toHaveLength(1);
    await userEvent.click(trigger);
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(['Finding', 'Patch AML', 'Rotate keys']);
    expect(items[0].getAttribute('href')).toBe(FINDING_URL);
    expect(items[2].getAttribute('href')).toBe('https://xtm.example/ctem/cases/c-2');
    const group = screen.getByRole('group', { name: '2 cases' });
    expect(Array.from(group.querySelectorAll('[role=menuitem]'), (item) => item.textContent)).toEqual(['Patch AML', 'Rotate keys']);
  });
});
