/** @vitest-environment jsdom */
import { SECTION_KEYS } from '@app/module/client';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import type { FunctionComponent } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FinancialProfileAnswers } from './financial-profile-schema';
import { FinancialProfileQuestionnaireFields } from './financial-profile-questionnaire-fields';
import { EMPTY_FINANCIAL_PROFILE_ANSWERS } from './financial-profile-schema';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const Harness: FunctionComponent = () => {
  const form = useForm<FinancialProfileAnswers>({ defaultValues: EMPTY_FINANCIAL_PROFILE_ANSWERS });
  return <I18nProvider i18n={i18n}><FinancialProfileQuestionnaireFields form={form} revenueBand={null} countries={[]} /></I18nProvider>;
};

describe('FinancialProfileQuestionnaireFields', () => {
  it('starts with every section open', () => {
    render(<Harness />);

    const triggers = screen.getAllByRole('button', { expanded: true });
    expect(triggers).toHaveLength(SECTION_KEYS.length);
    expect(screen.queryAllByRole('button', { expanded: false })).toHaveLength(0);
  });
});
