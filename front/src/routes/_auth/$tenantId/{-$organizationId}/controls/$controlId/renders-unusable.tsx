import { createFileRoute } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { CapabilityRendersUnusableTab } from '../../../../../../features/controls/capability/components/capability-renders-unusable-tab';
import { Route as ControlRoute } from './route';

const CapabilityRendersUnusablePage = () => {
  const { capability } = ControlRoute.useLoaderData();
  return <CapabilityRendersUnusableTab capability={capability} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/controls/$controlId/renders-unusable')({
  loader: () => ({ crumb: t`Renders unusable` }),
  component: CapabilityRendersUnusablePage,
});
