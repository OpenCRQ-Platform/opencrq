import { t } from '@lingui/core/macro';
import { isDisplayedJobKind } from '@app/module/client';
import { createFileRoute, linkOptions, notFound, Outlet } from '@tanstack/react-router';
import { JobDetailShell } from '../../../../../../../../features/jobs';
import { trpcClient } from '../../../../../../../../lib';
import { EntityUnavailable } from '../../../../../../../../components/layout';

const RouteComponent = () => {
  const { jobKind } = Route.useParams();
  const { job } = Route.useLoaderData();
  return (
    <JobDetailShell kind={jobKind} initialJob={job}>
      <Outlet />
    </JobDetailShell>
  );
};

const JobKindNotFound = () => (
  <EntityUnavailable
    title={t`Job unavailable`}
    description={t`This job has been deleted or is no longer accessible.`}
    listLabel={t`See all jobs`}
    listLink={linkOptions({ from: '/$tenantId/{-$organizationId}/settings/jobs/kinds/$jobKind', to: '..' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/settings/jobs/kinds/$jobKind')({
  component: RouteComponent,
  notFoundComponent: JobKindNotFound,
  beforeLoad: ({ params }) => {
    if (!isDisplayedJobKind(params.jobKind)) {
      throw notFound();
    }
  },
  loader: async ({ params }) => {
    const job = await trpcClient.jobs.getJobKind.query({ kind: params.jobKind });
    return { job, crumb: params.jobKind };
  },
});
