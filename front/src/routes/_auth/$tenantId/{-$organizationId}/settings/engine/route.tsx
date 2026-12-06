import { Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, Outlet, redirect } from '@tanstack/react-router';
import { NavToolbarMenu } from '../../../../../../components/layout';
import { GapIcon } from '../../../../../../components/ui/gap-icon';
import { useHasManageSecurity } from '../../../../../../hooks/utils/use-has-manage-security';
import { trpcClient } from '../../../../../../lib';

const MEASUREMENT_RULES_PATH = /\/settings\/engine\/measurement-rules\/?$/;

const EngineSettingsLayout = () => {
  const hasManageSecurity = useHasManageSecurity();
  const measurementRules = {
    linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/settings/engine', to: 'measurement-rules' }),
    label: t`Measurement Rules`,
    icon: <Icon name="flask-conical" size={16} />,
  };
  const entries = hasManageSecurity
    ? [
      { linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/settings/engine', to: 'threat-relevance' }), label: t`Threat Relevance`, icon: <Icon name="radar" size={16} /> },
      { linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/settings/engine', to: 'crq-indicators' }), label: t`CRQ Indicators`, icon: <GapIcon name="gauge" size={16} /> },
      { linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/settings/engine', to: 'dependency-rules' }), label: t`Dependency Rules`, icon: <Icon name="link-2" size={16} /> },
      measurementRules,
    ]
    : [measurementRules];
  return (
    <div className="mr-[200px]">
      <Outlet />
      <NavToolbarMenu entries={entries} />
    </div>
  );
};

/** A member without MANAGE_SECURITY reads the measurement rules only, the rest of the engine settings being refused to them. */
export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/settings/engine')({
  beforeLoad: async ({ params, location }) => {
    if (!MEASUREMENT_RULES_PATH.test(location.pathname) && !await trpcClient.capabilities.hasManageSecurity.query()) {
      throw redirect({ to: '/$tenantId/{-$organizationId}/settings/engine/measurement-rules', params: { tenantId: params.tenantId, organizationId: params.organizationId } });
    }
  },
  loader: () => ({ crumb: t`Engine` }),
  component: EngineSettingsLayout,
});
