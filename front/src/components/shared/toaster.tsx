import { Snackbar, SnackbarProvider, SnackbarViewport } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { useToast } from '../../lib/toast';
import { toSnackbarProps } from './toaster-utils';

export const Toaster: FunctionComponent = () => {
  const { toasts, dismiss } = useToast();

  return (
    <SnackbarProvider>
      {toasts.map(({ id, open, variant, title, description, duration, action, actionAltText, onClose }) => (
        <Snackbar
          key={id}
          {...toSnackbarProps({ variant, title, description })}
          open={open}
          duration={duration}
          action={action}
          actionAltText={actionAltText}
          closeLabel={t`Close`}
          onOpenChange={(isOpen) => {
            if (!isOpen) {
              onClose?.();
              dismiss(id);
            }
          }}
        />
      ))}
      {/* FDS-WORKAROUND #6 (fds-migration/LIBRARY-FEEDBACK.md) */}
      {/* A modal drawer is portalled after the viewport at the same level and would paint over a toast raised while it is open. */}
      {/* eslint-disable-next-line lingui/no-unlocalized-strings -- CSS value, not copy */}
      <SnackbarViewport style={{ zIndex: 'calc(var(--fds-z-overlay, 50) + 1)', pointerEvents: 'auto' }} />
    </SnackbarProvider>
  );
};
