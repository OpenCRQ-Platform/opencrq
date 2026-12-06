import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { ThirdPartyXtmOneTab } from '../../../../../../features';
import { Route as ThirdPartyRoute } from '../$thirdPartyId';

const ThirdPartyXtmOnePage = () => {
  const { thirdParty } = ThirdPartyRoute.useLoaderData();
  return <ThirdPartyXtmOneTab thirdPartyId={thirdParty.id} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/xtm-one')({
  loader: () => ({ crumb: t`XTM One` }),
  component: ThirdPartyXtmOnePage,
});
