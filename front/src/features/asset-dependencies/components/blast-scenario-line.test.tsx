/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BlastScenarioLine } from './blast-scenario-line';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const chips = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'].map((name) => ({ id: name, name, color: 'red' }));

describe('BlastScenarioLine', () => {
  it('should name each failing asset once: the first ones as chips and only the others in the menu behind the count', async () => {
    render(
      <I18nProvider i18n={i18n}>
        <BlastScenarioLine headline="5 assets failing" details={[]} chips={chips} onRemove={() => undefined} onAdd={() => undefined} onClearAll={() => undefined} isOverCanvas={false} />
      </I18nProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Show the other failing assets' }));

    const menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Delta', 'Echo']);
    expect(screen.getAllByText('Alpha')).toHaveLength(1);
  });
});
