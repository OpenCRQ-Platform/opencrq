import { createFileRoute, redirect } from '@tanstack/react-router';
import { formerThirdPartyAddress } from '../../../../../features/third-parties/third-parties-utils';

const TAB_ROUTES = {
  'overview': '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/overview',
  'endpoints': '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/endpoints',
  'received-data': '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/received-data',
  'threat-intelligence': '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/threat-intelligence',
  'xtm-one': '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/xtm-one',
} as const;

/** Links to the pages' former address keep working for one release. */
export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/suppliers/$')({
  beforeLoad: ({ params: { _splat, tenantId, organizationId } }) => {
    const { thirdPartyId, tab } = formerThirdPartyAddress(_splat);
    if (thirdPartyId === null) {
      throw redirect({ to: '/$tenantId/{-$organizationId}/third-parties', params: { tenantId, organizationId }, search: true, replace: true });
    }
    throw redirect({
      to: tab === null ? '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId' : TAB_ROUTES[tab],
      params: { tenantId, organizationId, thirdPartyId },
      search: true,
      replace: true,
    });
  },
});
