import { Drawer, DrawerBody, DrawerHeader, DrawerTrigger } from '@filigran/design-system';
import type { DrawerSize } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { ComponentPropsWithRef, FunctionComponent, ReactNode } from 'react';
import { DrawerContent } from './drawer-content';
import { useDrawerOpenState } from './use-drawer-open-state';

interface DisplayDrawerProps {
  title: string,
  /** One line above the title: the kind of object the drawer shows. */
  overline?: string,
  /** A short status after the title, a `Badge` or a `Chip`. */
  badge?: ReactNode,
  /** The header's actions: at most three icon buttons and one text button. */
  actions?: ReactNode,
  size?: DrawerSize,
  children: ReactNode,
  open?: boolean,
  onClose?: () => void,
  trigger?: ReactNode,
  onOpenAutoFocus?: ComponentPropsWithRef<typeof DrawerContent>['onOpenAutoFocus'],
  onCloseAutoFocus?: ComponentPropsWithRef<typeof DrawerContent>['onCloseAutoFocus'],
}

/** Shows an object read-only. A drawer whose content is a form with a footer is a `FormDrawer`. */
export const DisplayDrawer: FunctionComponent<DisplayDrawerProps> = ({
  open,
  trigger,
  title,
  overline,
  badge,
  actions,
  size,
  children,
  onClose,
  onOpenAutoFocus,
  onCloseAutoFocus,
}) => {
  const { currentOpen, handleOpenChange } = useDrawerOpenState({ open, onClose });

  return (
    <Drawer open={currentOpen} onOpenChange={handleOpenChange}>
      {trigger && <DrawerTrigger asChild>{trigger}</DrawerTrigger>}
      <DrawerContent size={size} onOpenAutoFocus={onOpenAutoFocus} onCloseAutoFocus={onCloseAutoFocus}>
        <DrawerHeader overline={overline} title={title} badge={badge} actions={actions} closeLabel={t`Close`} backLabel={t`Back`} />
        <DrawerBody>{children}</DrawerBody>
      </DrawerContent>
    </Drawer>
  );
};
