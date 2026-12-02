import { DrawerBody, Spinner } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';

/** What a drawer shows while its own data loads: a spinner in the body and no footer. */
export const DrawerLoading: FunctionComponent = () => (
  <DrawerBody className="items-center justify-center">
    <Spinner size="xl" label={t`Loading`} />
  </DrawerBody>
);

/** The same spinner for content already inside a `DrawerBody`, as a `DisplayDrawer`'s children are. */
export const DrawerBodyLoading: FunctionComponent = () => (
  <div className="flex flex-1 items-center justify-center">
    <Spinner size="xl" label={t`Loading`} />
  </div>
);
