import { Button, Text } from '@filigran/design-system';
import type { ErrorComponentProps } from '@tanstack/react-router';
import { isNotFound, useCanGoBack, useMatches, useRouter } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useEffect } from 'react';
import { reloadPage } from '../../lib';
import { clientReportQueue } from '../../stores';
import { ErrorPage } from '../shared/error-page';
import { useIsInsideLayout } from '../shared/layout-context';
import { GapIcon } from '../ui/gap-icon';

export const RouteErrorComponent = ({ error }: ErrorComponentProps) => {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const matches = useMatches();

  const isInsideLayout = useIsInsideLayout();
  const lastCrumb = [...matches].reverse().find((m) => m.loaderData?.crumb)?.loaderData?.crumb;
  const notFound = isNotFound(error);

  useEffect(() => {
    if (!notFound && error instanceof Error) {
      clientReportQueue.reportClientError(error, 'route');
    }
  }, [error, notFound]);

  let title: string;
  if (!isInsideLayout) {
    title = t`Could not load page`;
  } else if (lastCrumb) {
    title = t`Could not load ${lastCrumb}`;
  } else {
    title = t`Something went wrong`;
  }

  const description = notFound
    ? t`The page you are looking for doesn't exist.`
    : t`Something went wrong while loading this page.`;

  return (
    <ErrorPage>
      <div className="relative mb-3 mx-auto w-fit">
        <div className="absolute inset-0 rounded-full blur-xl bg-feedback-error-secondary-transparency-20" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-feedback-error-secondary-transparency-20">
          <GapIcon name="server-off" size={24} className="text-feedback-error-primary" />
        </div>
      </div>
      <Text as="h1" variant="title-md">{title}</Text>
      <Text variant="content-compact" className="text-default-secondary">{description}</Text>
      <div className="mt-4 flex justify-center gap-2">
        {canGoBack ? (
          <Button priority="secondary" onClick={() => router.history.back()}><Trans>Go Back</Trans></Button>
        ) : null}
        <Button priority="secondary" onClick={reloadPage}><Trans>Reload</Trans></Button>
      </div>
    </ErrorPage>
  );
};
