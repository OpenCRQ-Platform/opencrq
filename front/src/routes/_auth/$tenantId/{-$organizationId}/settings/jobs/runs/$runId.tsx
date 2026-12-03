import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound } from '@tanstack/react-router';
import { RunDetailPage } from '../../../../../../../features/jobs';
import { readByAddress, trpcClient } from '../../../../../../../lib';
import { EntityUnavailable } from '../../../../../../../components/layout';

const RouteComponent = () => {
  const { run } = Route.useLoaderData();
  return <RunDetailPage initialRun={run} />;
};

const RunNotFound = () => (
  <EntityUnavailable
    title={t`Run unavailable`}
    description={t`This run has been deleted or is no longer accessible.`}
    listLabel={t`See all runs`}
    listLink={linkOptions({ from: '/$tenantId/{-$organizationId}/settings/jobs/runs/$runId', to: '..' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/settings/jobs/runs/$runId')({
  component: RouteComponent,
  notFoundComponent: RunNotFound,
  loader: async ({ params }) => {
    const run = await readByAddress(trpcClient.jobs.getRun.query({ id: params.runId }));
    if (!run) {
      throw notFound();
    }
    return { run, crumb: params.runId };
  },
});
