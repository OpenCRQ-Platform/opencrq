import type { ReactNode } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { DrawerFormBody } from './drawer-form-body';
import { useFormDrawerDirtyCheck } from './form-drawer';

interface DrawerFormProps<T extends FieldValues> {
  form: UseFormReturn<T>,
  onSubmit: (values: T) => void,
  className?: string,
  children: ReactNode,
  /** Rendered after the fields, inside the scrolling body: at the bottom of a short form, below the fields of a long one. */
  footer?: ReactNode,
}

export const DrawerForm = <T extends FieldValues>({
  form,
  onSubmit,
  className,
  children,
  footer,
}: DrawerFormProps<T>) => {
  useFormDrawerDirtyCheck(form);

  return (
    <DrawerFormBody onSubmit={form.handleSubmit(onSubmit)} className={className}>
      {children}
      {footer}
    </DrawerFormBody>
  );
};
