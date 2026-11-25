/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LinkRolesField } from './link-roles-field';

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(cleanup);

const renderField = (error?: string) => render(
  <I18nProvider i18n={i18n}>
    <LinkRolesField value={[]} onChange={vi.fn()} error={error} />
  </I18nProvider>,
);

describe('LinkRolesField', () => {
  it('should show its error right under the roles, before the inherited criteria', () => {
    renderField('Choose at least one role');

    const roles = screen.getByRole('group', { name: 'Role' });
    const message = screen.getByText('Choose at least one role');
    const criteria = screen.getByRole('group', { name: 'Inherited criteria' });
    expect(roles.getAttribute('aria-describedby')).toBe(message.id);
    expect(roles.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(message.compareDocumentPosition(criteria) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('should show no error by default', () => {
    renderField();

    expect(screen.getByRole('group', { name: 'Role' }).getAttribute('aria-describedby')).toBeNull();
  });
});
