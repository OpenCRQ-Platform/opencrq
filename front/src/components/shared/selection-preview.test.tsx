import { i18n } from '@lingui/core';
import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { SelectionPreview } from './selection-preview';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('SelectionPreview', () => {
  it('says how many are selected and shows the one the panel is on', () => {
    render(
      <SelectionPreview
        options={[{ id: 'a', label: 'First' }, { id: 'b', label: 'Second' }, { id: 'c', label: 'Third' }]}
        value="b"
        onChange={() => undefined}
      />,
    );

    expect(screen.getByText('3 selected')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Element shown in the panel' }).textContent).toContain('Second');
  });
});
