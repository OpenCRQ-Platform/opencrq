import { Button } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { ToastOptions } from '../lib/toast';

export const reloadToastAction = (): Pick<ToastOptions, 'action' | 'actionAltText'> => ({
  actionAltText: t`Reload the page`,
  action: (
    <Button priority="secondary" size="sm" onClick={() => window.location.reload()}>
      {t`Reload`}
    </Button>
  ),
});
