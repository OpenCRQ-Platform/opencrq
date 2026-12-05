/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render as renderPlain, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { RendersUnusableLink } from '../types/capability';
import { RendersUnusableSection } from './renders-unusable-section';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(cleanup);

const render = (ui: ReactElement) => renderPlain(<I18nProvider i18n={i18n}>{ui}</I18nProvider>);

const link = (techniqueExternalId: string, unusableDuration: RendersUnusableLink['unusableDuration']): RendersUnusableLink => ({
  techniqueId: techniqueExternalId.toLowerCase(),
  techniqueExternalId,
  techniqueName: techniqueExternalId,
  unusableDuration,
});

const CLASSICAL_NOTE = 'For every other outcome, a link that holds until a quantum computer can decrypt counts as a block, so Prevention lists it too.';

describe('RendersUnusableSection', () => {
  it('should count the links and say what the effect means', () => {
    render(<RendersUnusableSection links={[link('T1040', 'beyond_quantum_horizon'), link('T1557', 'beyond_quantum_horizon')]} />);

    expect(screen.getByRole('heading', { name: 'Renders unusable' })).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('techniques whose data stays unreadable')).toBeTruthy();
    expect(screen.getByText(/The attack still takes the data, but what it takes stays unreadable/)).toBeTruthy();
    expect(screen.queryByText(CLASSICAL_NOTE)).toBeNull();
  });

  it('should say a classical link also counts as a block, listed under Prevention', () => {
    render(<RendersUnusableSection links={[link('T1040', 'classical')]} />);

    expect(screen.getByText('technique whose data stays unreadable')).toBeTruthy();
    expect(screen.getByText(CLASSICAL_NOTE)).toBeTruthy();
  });
});
