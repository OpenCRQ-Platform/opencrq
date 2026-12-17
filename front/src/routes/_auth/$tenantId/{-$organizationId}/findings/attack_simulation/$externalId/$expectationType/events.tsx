import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { UniqueTechniqueEvents } from '../../../../../../../../features/unique-technique-finding';
import { Route as UniqueTechniqueFindingRoute } from './route';

const UniqueTechniqueFindingEventsTab = () => {
  const { organizationId } = Route.useParams();
  const { finding } = UniqueTechniqueFindingRoute.useLoaderData();
  return (
    <UniqueTechniqueEvents
      externalId={finding.externalId}
      expectationType={finding.expectationType}
      organizationId={organizationId ?? null}
      connectorName={finding.sources.at(0) ?? t`Connector`}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/attack_simulation/$externalId/$expectationType/events')({
  loader: () => ({ crumb: t`Events` }),
  component: UniqueTechniqueFindingEventsTab,
});
