import { Link, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactNode } from 'react';
import { AuthNotice } from './auth-notice';
import { SignedInAs } from './signed-in-as';

const SIGN_IN_SETUP_GUIDE_URL = 'https://filigran.io/docs/deploy/configure/opencrq/#sign-in-to-opencrq';

interface NobodyHasAccessYetProps {
  user: { email: string, name: string | null },
  action: ReactNode,
}

const Step: FunctionComponent<{ number: number, children: ReactNode }> = ({ number, children }) => (
  <li className="flex items-start gap-3">
    <span
      aria-hidden="true"
      className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--fds-border-elevation-subtle)] bg-[var(--fds-bg-elevation-default-layer-2)]"
    >
      <Text as="span" variant="content-compact-bold">{number}</Text>
    </span>
    <Text as="span" variant="content-base">{children}</Text>
  </li>
);

/** A platform nobody belongs to yet opens to XTM One's platform administrator only, so the person setting it up is told which account to sign in with. */
export const NobodyHasAccessYet: FunctionComponent<NobodyHasAccessYetProps> = ({ user, action }) => (
  <AuthNotice
    title={t`Nobody has access to this OpenCRQ yet`}
    description={t`A new OpenCRQ opens to one account: XTM One's platform administrator, the account XTM One was installed with. That account adds everyone else.`}
    action={action}
  >
    <ol className="flex flex-col gap-3">
      <Step number={1}><Trans>Sign in with <strong>XTM One's platform administrator</strong> account.</Trans></Step>
      <Step number={2}><Trans>Open <strong>Settings &gt; Security &gt; Users</strong> and click <strong>Add members</strong>.</Trans></Step>
      <Step number={3}><Trans>Add yourself and your team to the <strong>Admin</strong> group, or to a group with fewer rights.</Trans></Step>
    </ol>
    <SignedInAs user={user} />
    <Link href={SIGN_IN_SETUP_GUIDE_URL} external externalLabel={t`(opens in a new tab)`}>
      <Trans>Read the setup guide</Trans>
    </Link>
  </AuthNotice>
);
