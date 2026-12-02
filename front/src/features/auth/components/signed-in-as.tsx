import { Avatar, Text } from '@filigran/design-system';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';

interface SignedInAsProps {
  user: { email: string, name: string | null },
}

/** The XTM One account a person signed in with, since signing in with the wrong one is the usual cause of having no access. */
export const SignedInAs: FunctionComponent<SignedInAsProps> = ({ user }) => {
  const { email, name } = user;
  const shownName = name ?? email;
  return (
    <div className="flex items-center gap-3 rounded-sm bg-[var(--fds-bg-elevation-default-layer-2)] px-4 py-3">
      <Avatar name={shownName} />
      <div className="flex min-w-0 flex-col">
        <Text as="span" variant="content-base-medium" className="[overflow-wrap:anywhere]"><Trans>Signed in as {shownName}</Trans></Text>
        <Text as="span" variant="content-compact" className="[overflow-wrap:anywhere] text-default-secondary">
          {name ? <Trans>{email}, through XTM One</Trans> : <Trans>Through XTM One</Trans>}
        </Text>
      </div>
    </div>
  );
};
