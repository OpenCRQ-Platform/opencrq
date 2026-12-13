import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { UniqueMisconfigurationEvents } from '../../../../../../../../features/unique-misconfiguration-finding';
import { Route as UniqueMisconfigurationFindingRoute } from './route';

const UniqueMisconfigurationFindingEventsTab = () => {
  const { organizationId } = Route.useParams();
  const { finding } = UniqueMisconfigurationFindingRoute.useLoaderData();
  return (
    <UniqueMisconfigurationEvents
      check={finding.check}
      kind={finding.kind}
      detail={finding.detail}
      organizationId={organizationId ?? null}
      connectorName={finding.sources.at(0) ?? t`Connector`}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind/events')({
  loader: () => ({ crumb: t`Events` }),
  component: UniqueMisconfigurationFindingEventsTab,
});
