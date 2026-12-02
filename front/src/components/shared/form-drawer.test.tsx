/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useRouter,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DrawerForm } from './drawer-form';
import { FormDrawer, useFormDrawerDirtyState, useFormDrawerNavigationGuard } from './form-drawer';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

afterEach(() => {
  cleanup();
});

const GuardedForm = () => {
  useFormDrawerNavigationGuard();
  const { history } = useRouter();
  const form = useForm({ defaultValues: { name: '' } });
  return (
    <DrawerForm form={form} onSubmit={() => {}}>
      <input aria-label="name" {...form.register('name')} />
      <button type="button" onClick={() => history.push('/other')}>Other page</button>
    </DrawerForm>
  );
};

const rootRoute = createRootRoute();
const drawerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => (
    <FormDrawer open title="Test drawer" onClose={() => {}}>
      <GuardedForm />
    </FormDrawer>
  ),
});
const otherRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/other',
  component: () => <div data-testid="other">other</div>,
});
const routeTree = rootRoute.addChildren([drawerRoute, otherRoute]);

const renderDrawer = async () => {
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(<I18nProvider i18n={i18n}><RouterProvider router={router} /></I18nProvider>);
  await act(() => router.load());
  return router;
};

describe('useFormDrawerNavigationGuard', () => {
  it('should navigate at once when the form is clean', async () => {
    await renderDrawer();

    fireEvent.click(screen.getByRole('button', { name: 'Other page' }));

    await waitFor(() => expect(screen.getByTestId('other')).toBeTruthy());
  });

  it('should hold a navigation behind the discard dialog when the form is dirty, and stay on Cancel', async () => {
    const router = await renderDrawer();

    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Quarterly plan' } });
    fireEvent.click(screen.getByRole('button', { name: 'Other page' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull());
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByLabelText<HTMLInputElement>('name').value).toBe('Quarterly plan');
  });

  it('should complete the held navigation once the changes are discarded', async () => {
    await renderDrawer();

    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Quarterly plan' } });
    fireEvent.click(screen.getByRole('button', { name: 'Other page' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));

    await waitFor(() => expect(screen.getByTestId('other')).toBeTruthy());
  });
});

describe('FormDrawer', () => {
  const renderPlain = (props: Partial<Parameters<typeof FormDrawer>[0]> = {}) => {
    const Form = () => {
      useFormDrawerDirtyState(true);
      return <p>Fields</p>;
    };
    return render(
      <I18nProvider i18n={i18n}>
        <FormDrawer open title="Create a plan" onClose={() => {}} {...props}>
          <Form />
        </FormDrawer>
      </I18nProvider>,
    );
  };

  it('should name the dialog by its title and show the overline above it', () => {
    renderPlain({ overline: 'Treatment plan' });

    expect(screen.getByRole('dialog', { name: 'Create a plan' })).toBeTruthy();
    expect(screen.getByText('Treatment plan')).toBeTruthy();
  });

  it('should default to the medium width and pass the size it is given to the panel', () => {
    const { unmount } = renderPlain();
    expect(screen.getByRole('dialog').className).toContain('w-overlay-md');
    unmount();

    renderPlain({ size: 'xl' });
    expect(screen.getByRole('dialog').className).toContain('w-overlay-xl');
  });

  it('should show the badge beside the title', () => {
    renderPlain({ badge: <span>ID-7</span> });

    expect(screen.getByText('ID-7')).toBeTruthy();
  });

  it('should ask before discarding when Escape is pressed on a dirty form', async () => {
    renderPlain();

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(await screen.findByText('Unsaved changes')).toBeTruthy();
  });
});
