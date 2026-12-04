import { Button, Text } from '@filigran/design-system';
import { Trans } from '@lingui/react/macro';
import { Link, useCanGoBack, useRouter } from '@tanstack/react-router';
import type { ComponentProps, FunctionComponent } from 'react';
import { ErrorPage } from '../shared/error-page';
import { GapIcon } from '../ui/gap-icon';

interface EntityUnavailableProps {
  title: string,
  description: string,
  listLabel: string,
  /** Where that list lives, built by the caller with `linkOptions(...)`. */
  listLink: Omit<ComponentProps<typeof Link>, 'children'>,
}

export const EntityUnavailable: FunctionComponent<EntityUnavailableProps> = ({ title, description, listLabel, listLink }) => {
  const router = useRouter();
  const canGoBack = useCanGoBack();

  return (
    <ErrorPage>
      <div className="relative mb-3 mx-auto w-fit">
        <div className="absolute inset-0 rounded-full blur-xl bg-feedback-error-secondary-transparency-20" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-feedback-error-secondary-transparency-20">
          <GapIcon name="file-x-corner" size={24} className="text-feedback-error-primary" />
        </div>
      </div>
      <Text as="h1" variant="title-md">{title}</Text>
      <Text variant="content-compact" className="text-default-secondary">{description}</Text>
      <div className="mt-4 flex justify-center gap-2">
        <Button asChild>
          <Link {...listLink}>{listLabel}</Link>
        </Button>
        {canGoBack ? (
          <Button priority="secondary" onClick={() => router.history.back()}><Trans>Go Back</Trans></Button>
        ) : null}
      </div>
    </ErrorPage>
  );
};
