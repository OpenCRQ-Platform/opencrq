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
      <div className="relative mb-m mx-auto w-fit">
        <div className="absolute inset-0 rounded-full blur-xl bg-red/15" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-red/10">
          <GapIcon name="server-off" size={24} className="text-red/80" />
        </div>
      </div>
      <Text as="h1" variant="title-md" className="mb-s">{t`Page not found`}</Text>
      <Text variant="content-compact" className="text-muted-foreground">{t`The page you are looking for doesn't exist.`}</Text>
      <div className="mt-l flex justify-center gap-s">
        {canGoBack ? (
          <Button priority="secondary" onClick={() => router.history.back()}><Trans>Go Back</Trans></Button>
        ) : null}
        <Button priority="secondary" onClick={reloadPage}><Trans>Reload</Trans></Button>
      </div>
    </ErrorPage>
  );
};
