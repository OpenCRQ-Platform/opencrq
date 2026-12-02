import type { SnackbarSeverity } from '@filigran/design-system';
import type { ToastOptions } from '../../lib/toast';

const SEVERITY_BY_VARIANT = {
  default: 'success',
  destructive: 'error',
  error: 'error',
  info: 'info',
} as const satisfies Record<NonNullable<ToastOptions['variant']>, SnackbarSeverity>;

/** The message is the primary line of a snackbar: a toast with only a description puts it in the title. */
export const toSnackbarProps = ({ variant, title, description }: Pick<ToastOptions, 'variant' | 'title' | 'description'>) => ({
  severity: SEVERITY_BY_VARIANT[variant ?? 'default'],
  title: title ?? description,
  description: title === undefined ? undefined : description,
});
