/** @vitest-environment jsdom */
import { TooltipProvider } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { HighlightedTechnique } from './ttp-matrix-cell';
import { TtpMatrixCell } from './ttp-matrix-cell';

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  Link: ({ children }: { children: ReactNode }) => <a href="#">{children}</a>,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const SUB_TECHNIQUES = [
  { id: 't1110-001', externalId: 'T1110.001', name: 'Password Guessing' },
  { id: 't1110-003', externalId: 'T1110.003', name: 'Password Spraying' },
];

const highlighted = (id: string, rest: Partial<HighlightedTechnique> = {}): HighlightedTechnique => ({
  id,
  color: 'blue',
  renderLink: ({ className, children }) => <span data-testid={id} className={className}>{children}</span>,
  ...rest,
});

const cell = (highlights: Array<HighlightedTechnique>, expandHighlightedSubTechniques?: boolean) => (
  <TooltipProvider>
    <TtpMatrixCell
      id="t1110"
      externalId="T1110"
      name="Brute Force"
      subTechniques={SUB_TECHNIQUES}
      highlightMap={new Map(highlights.map((highlight) => [highlight.id, highlight]))}
      defaultColor="blue"
      expandHighlightedSubTechniques={expandHighlightedSubTechniques}
    />
  </TooltipProvider>
);

describe('TtpMatrixCell', () => {
  it('should tint an accented parent on its own row, not behind its sub-techniques', () => {
    render(cell([highlighted('t1110', { accent: 'red' }), highlighted('t1110-001', { outlined: true })], true));

    const parentRow = screen.getByTestId('t1110').parentElement!;
    const wrapper = parentRow.parentElement!;
    expect(parentRow.style.boxShadow).toContain('red');
    expect(wrapper.style.boxShadow).toBe('');
    expect(screen.getByTestId('t1110-001').parentElement!.style.boxShadow).toBe('');
  });

  it('should open when a sub-technique becomes highlighted after it mounted, and fold back when none is', () => {
    const { rerender } = render(cell([], true));
    expect(screen.queryByText('Password Guessing')).toBeNull();

    rerender(cell([highlighted('t1110-001')], true));
    expect(screen.getByText('Password Guessing')).toBeTruthy();

    rerender(cell([], true));
    expect(screen.queryByText('Password Guessing')).toBeNull();
  });
});
