import { Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, Outlet, redirect } from '@tanstack/react-router';
import { NavToolbarMenu } from '../../../../../../components/layout';
import { GapIcon } from '../../../../../../components/ui/gap-icon';
import { trpcClient } from '../../../../../../lib';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/settings/engine')({
  beforeLoad: async ({ params }) => {
    if (!await trpcClient.capabilities.hasManageSecurity.query()) {
      throw redirect({ to: '/$tenantId/{-$organizationId}', params: { tenantId: params.tenantId, organizationId: params.organizationId } });
    }
  },
  loader: () => ({ crumb: t`Engine` }),
  component: () => {
    const entries = [
      { linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/settings/engine', to: 'threat-relevance' }), label: t`Threat Relevance`, icon: <Icon name="radar" size={16} /> },
      { linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/settings/engine', to: 'crq-indicators' }), label: t`CRQ Indicators`, icon: <GapIcon name="gauge" size={16} /> },
      { linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/settings/engine', to: 'dependency-rules' }), label: t`Dependency Rules`, icon: <Icon name="link-2" size={16} /> },
    ];
    return (
      <div className="mr-[200px]">
        <Outlet />
        <NavToolbarMenu entries={entries} />
      </div>
    );
  },
});
