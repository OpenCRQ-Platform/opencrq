import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound } from '@tanstack/react-router';
import { PlatformUserDetails } from '../../../../../features/users/components/platform-user-details';
import { readByAddress, trpcClient } from '../../../../../lib';
import { EntityUnavailable } from '../../../../../components/layout';

const PlatformUserNotFound = () => (
  <EntityUnavailable
    title={t`User unavailable`}
    description={t`This user has been deleted or is no longer accessible.`}
    listLabel={t`See all users`}
    listLink={linkOptions({ from: '/platform/security/users/$userId', to: '..' })}
  />
);

export const Route = createFileRoute('/_auth/platform/security/users/$userId')({
  loader: async ({ params }) => {
    const user = await readByAddress(trpcClient.users.getPlatformUser.query({ id: params.userId }));
    if (!user) {
      throw notFound();
    }
    return { user, crumb: user.name ?? user.email };
  },
  notFoundComponent: PlatformUserNotFound,
  component: function PlatformUserComponent() {
    const { user } = Route.useLoaderData();
    return <PlatformUserDetails userId={user.id} initialUser={user} />;
  },
});
