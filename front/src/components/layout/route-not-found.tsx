import { Button, Text } from '@filigran/design-system';
import { useCanGoBack, useRouter } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { reloadPage } from '../../lib';
import { ErrorPage } from '../shared/error-page';
import { GapIcon } from '../ui/gap-icon';

export const RouteNotFoundComponent = () => {
  const router = useRouter();
  const canGoBack = useCanGoBack();

  return (
    <ErrorPage>
      <div className="relative mb-3 mx-auto w-fit">
        <div className="absolute inset-0 rounded-full blur-xl bg-feedback-error-secondary-transparency-20" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-feedback-error-secondary-transparency-20">
          <GapIcon name="server-off" size={24} className="text-feedback-error-primary" />
        </div>
      </div>
      <Text as="h1" variant="title-md">{t`Page not found`}</Text>
      <Text variant="content-compact" className="text-default-secondary">{t`The page you are looking for doesn't exist.`}</Text>
      <div className="mt-4 flex justify-center gap-2">
        {canGoBack ? (
          <Button priority="secondary" onClick={() => router.history.back()}><Trans>Go Back</Trans></Button>
        ) : null}
        <Button priority="secondary" onClick={reloadPage}><Trans>Reload</Trans></Button>
      </div>
    </ErrorPage>
  );
};
