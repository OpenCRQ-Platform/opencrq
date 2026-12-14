/** @vitest-environment jsdom */
import type { EffectiveSecurityNeeds } from '@app/module/client';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EffectiveSecurityNeedsFields } from './effective-security-needs';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const UNRATED: EffectiveSecurityNeeds = { availability: null, integrity: null, confidentiality: null, traceability: null };
const CATEGORIES = [
  { code: 'personal-data', name: 'Personal data' },
  { code: 'regulated-function-or-data', name: 'Regulated function or data' },
];
const STARTING_POINT = /A default is a starting point/;

const renderNeeds = (needs: EffectiveSecurityNeeds) => render(
  <I18nProvider i18n={i18n}>
    <EffectiveSecurityNeedsFields needs={needs} categories={CATEGORIES} />
  </I18nProvider>,
);

describe('EffectiveSecurityNeedsFields', () => {
  it('should name the categories a defaulted need comes from and say a rating replaces it', () => {
    renderNeeds({
      ...UNRATED,
      integrity: { level: 'high', origin: 'defaulted', categoryCodes: ['personal-data', 'regulated-function-or-data'] },
    });

    expect(screen.getByText('Default from Personal data and Regulated function or data')).toBeTruthy();
    expect(screen.getByText(STARTING_POINT)).toBeTruthy();
  });

  it('should show a rated need without any default mark', () => {
    renderNeeds({ ...UNRATED, confidentiality: { level: 'very_high', origin: 'rated', categoryCodes: [] } });

    expect(screen.getAllByText('Very High')).toHaveLength(2);
    expect(screen.queryByText(/Default/)).toBeNull();
    expect(screen.queryByText(STARTING_POINT)).toBeNull();
  });

  it('should mark the overall level defaulted only when no rated need reaches it', () => {
    renderNeeds({
      ...UNRATED,
      availability: { level: 'low', origin: 'rated', categoryCodes: [] },
      traceability: { level: 'high', origin: 'defaulted', categoryCodes: ['personal-data'] },
    });

    expect(screen.getByText('Default')).toBeTruthy();
  });

  it('should read Not set on every field of an asset without any need', () => {
    renderNeeds(UNRATED);

    expect(screen.getAllByText('Not set')).toHaveLength(5);
  });
});
