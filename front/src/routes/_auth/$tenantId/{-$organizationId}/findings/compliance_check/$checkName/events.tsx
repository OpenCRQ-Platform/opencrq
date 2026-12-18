import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { UniqueMisconfigurationEvents } from '../../../../../../../features/unique-misconfiguration-finding';
import { Route as UniqueComplianceCheckRoute } from './route';

const UniqueComplianceCheckEventsTab = () => {
  const { organizationId } = Route.useParams();
  const { finding, checkRef } = UniqueComplianceCheckRoute.useLoaderData();
  return (
    <UniqueMisconfigurationEvents
      checkRef={checkRef}
      organizationId={organizationId ?? null}
      connectorName={finding.sources.at(0) ?? t`Connector`}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/compliance_check/$checkName/events')({
  loader: () => ({ crumb: t`Events` }),
  component: UniqueComplianceCheckEventsTab,
});
