import { DrawerBody } from '@filigran/design-system';
import type { ComponentPropsWithRef, FunctionComponent } from 'react';
import { cn } from '../../utils';

type DrawerFormBodyProps = ComponentPropsWithRef<'form'>;

/**
 * The form of a drawer, which is also its scrolling body: the footer is its last child, so it
 * scrolls with the fields and the submit button stays inside the form. `noValidate` because the
 * design-system `required` prop sets the native attribute, whose bubble would fire before zod.
 */
export const DrawerFormBody: FunctionComponent<DrawerFormBodyProps> = ({
  className,
  ref,
  ...props
}) => (
  <DrawerBody asChild>
    <form ref={ref} noValidate className={cn('gap-4', className)} {...props} />
  </DrawerBody>
);
