import { DrawerContent as FdsDrawerContent } from '@filigran/design-system';
import type { ComponentPropsWithRef, FunctionComponent } from 'react';

type DrawerContentProps = ComponentPropsWithRef<typeof FdsDrawerContent>;

/** The panel of every wrapper drawer: medium unless a call site asks for another size, and no description to announce. */
export const DrawerContent: FunctionComponent<DrawerContentProps> = ({ size, ...props }) => (
  <FdsDrawerContent aria-describedby={undefined} size={size ?? 'md'} {...props} />
);
