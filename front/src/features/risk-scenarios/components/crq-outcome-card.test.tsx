/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CrqRun } from './crq-run-cards';
import { CrqLossCard, CrqOutcomeCard } from './crq-run-cards';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const runOf = (engine: string): CrqRun => {
  const base = { engine, aleMean: 7000, aleP10: 3000, aleP90: 12_000, aleAtMemorylessDetection: null, outcomeBlocked: 0.868, outcomeEvicted: 0.033, outcomeImpactDetected: 0, outcomeImpactUndetected: 0.099 };
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the cards read the outcome and loss fields and the engine alone
  return base as unknown as CrqRun;
};

const renderCard = (engine: string) => render(
  <I18nProvider i18n={i18n}>
    <CrqOutcomeCard run={runOf(engine)} />
  </I18nProvider>,
);

const rowValue = (label: string) => screen.getByText(label).nextElementSibling?.textContent;

describe('CrqOutcomeCard', () => {
  it('reads a ransomware engine run as encryptions, never as an unnoticed lower bound', () => {
    renderCard('ransomware-v4');

    expect(rowValue('Encrypted')).toBe('9.9%');
    expect(rowValue('Stopped before encryption')).toBe('86.8%');
    expect(rowValue('Contained in time')).toBe('3.3%');
    expect(screen.queryByText('Impact, unnoticed (lower bound)')).toBeNull();
  });

  it('keeps the four attack run outcomes for an attack run', () => {
    renderCard('attack-run');

    expect(screen.getByText('Attack run outcomes')).toBeTruthy();
    expect(screen.getByText('Impact, unnoticed (lower bound)')).toBeTruthy();
  });
});

describe('CrqLossCard', () => {
  it('leaves out the attack run\'s detection accumulator under a ransomware engine run', () => {
    render(<I18nProvider i18n={i18n}><CrqLossCard run={runOf('ransomware-v4')} /></I18nProvider>);

    expect(screen.queryByText('With the detection accumulator off')).toBeNull();
  });

  it('keeps it for an attack run', () => {
    render(<I18nProvider i18n={i18n}><CrqLossCard run={runOf('attack-run')} /></I18nProvider>);

    expect(screen.getByText('With the detection accumulator off')).toBeTruthy();
  });
});
