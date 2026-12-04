import { Button } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { ToastOptions } from '../lib/toast';
import { reloadPage } from '../lib/reload-page';

export const reloadToastAction = (): Pick<ToastOptions, 'action' | 'actionAltText'> => ({
  actionAltText: t`Reload the page`,
  action: (
    <Button priority="secondary" size="sm" onClick={reloadPage}>
      {t`Reload`}
    </Button>
  ),
});
