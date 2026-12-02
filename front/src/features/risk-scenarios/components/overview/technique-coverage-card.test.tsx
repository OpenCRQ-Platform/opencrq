/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TechniqueCoverageCard } from './technique-coverage-card';

vi.mock('../../../../components/shared', () => ({
  SectionCard: ({ children }: { children: ReactNode }) => <section>{children}</section>,
}));

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const renderCard = (props: Parameters<typeof TechniqueCoverageCard>[0]) => render(
  <I18nProvider i18n={i18n}>
    <TechniqueCoverageCard {...props} />
  </I18nProvider>,
);

describe('TechniqueCoverageCard', () => {
  it('should mark one region busy while the latest run loads', () => {
    const { container } = renderCard({ pending: true, techniqueCount: null, coveredTechniqueCount: null, runDate: null });

    expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(1);
  });

  it('should show empty values, not a load, for a scenario without a run', () => {
    const { container } = renderCard({ pending: false, techniqueCount: null, coveredTechniqueCount: null, runDate: null });

    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    expect(screen.getAllByText('-')).toHaveLength(3);
  });

  it('should show the counts and the uncovered difference of a run', () => {
    renderCard({ pending: false, techniqueCount: 12, coveredTechniqueCount: 9, runDate: '1 Dec 2026' });

    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('9')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });
});
