import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { UniqueMisconfigurationEvents } from '../../../../../../../../features/unique-misconfiguration-finding';
import { Route as UniqueMisconfigurationFindingRoute } from './route';

const UniqueMisconfigurationFindingEventsTab = () => {
  const { organizationId } = Route.useParams();
  const { finding, checkRef } = UniqueMisconfigurationFindingRoute.useLoaderData();
  return (
    <UniqueMisconfigurationEvents
      checkRef={checkRef}
      organizationId={organizationId ?? null}
      connectorName={finding.sources.at(0) ?? t`Connector`}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/events')({
  loader: () => ({ crumb: t`Events` }),
  component: UniqueMisconfigurationFindingEventsTab,
});
