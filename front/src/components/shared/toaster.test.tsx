/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { toast, useToast } from '../../lib/toast';
import { Toaster } from './toaster';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

// The store lives at module level and the worker shares its registry, so each test leaves it empty.
afterEach(() => {
  const { result } = renderHook(() => useToast());
  act(() => {
    result.current.dismiss();
  });
  cleanup();
});

describe('Toaster', () => {
  it('should close a toast from its close button', async () => {
    render(
      <I18nProvider i18n={i18n}>
        <Toaster />
      </I18nProvider>,
    );
    act(() => {
      toast({ description: 'Group updated.', duration: Infinity });
    });
    expect(await screen.findByText('Group updated.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByText('Group updated.')).toBeNull());
  });

  it('should tell a toast the reader closed it, and not one another toast replaced', async () => {
    const closed: Array<string> = [];
    render(
      <I18nProvider i18n={i18n}>
        <Toaster />
      </I18nProvider>,
    );
    act(() => {
      toast({ description: 'Replaced.', duration: Infinity, onClose: () => closed.push('replaced') });
      toast({ description: 'Closed.', duration: Infinity, onClose: () => closed.push('closed') });
    });
    expect(await screen.findByText('Closed.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(closed).toEqual(['closed']));
  });
});
