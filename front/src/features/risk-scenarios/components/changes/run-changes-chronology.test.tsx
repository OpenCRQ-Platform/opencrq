/** @vitest-environment jsdom */
import type { ChangeEvent } from '@app/module/client';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DatedRow } from './run-changes-chronology';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const event = (overrides: Partial<ChangeEvent>): ChangeEvent => ({
  category: 'attacker-mixture',
  moment: { kind: 'run', runId: 'later' },
  direction: 'up',
  item: { kind: 'actor-class-share', key: 'opportunistic_crime', label: null, link: null },
  sentence: { key: 'value-changed', parts: {} },
  values: null,
  ...overrides,
});

const renderRow = (changeEvent: ChangeEvent) => render(
  <I18nProvider i18n={i18n}>
    <DatedRow event={changeEvent} />
  </I18nProvider>,
);

describe('DatedRow', () => {
  it('should show the before and after shares of an attacker-mixture change', () => {
    renderRow(event({ values: { format: 'share', before: 0.2, after: 0.35 } }));

    expect(screen.getByText('20.0%')).toBeTruthy();
    expect(screen.getByText(/35\.0%/)).toBeTruthy();
    expect(screen.getByLabelText('to')).toBeTruthy();
  });

  it('should show the before and after counts of the admitted actors', () => {
    renderRow(event({
      direction: 'none',
      item: { kind: 'run-figure', key: 'admitted-actor-count', label: null, link: null },
      values: { format: 'count', before: 12, after: 15 },
    }));

    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText(/15/)).toBeTruthy();
  });

  it('should show no value when the change carries none', () => {
    renderRow(event({ values: null }));

    expect(screen.queryByLabelText('to')).toBeNull();
  });
});
