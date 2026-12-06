import { createFileRoute, Navigate, stripSearchParams } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { ControlAssets } from '../../../../../../features/controls/capability/components/control-assets';
import { CONTROL_ASSETS_LIST_SEARCH_DEFAULTS, controlAssetsListSearchSchema } from '../../../../../../features/controls/capability/control-assets-list-search';
import { isMeasuredControl } from '../../../../../../features/controls/capability/utils/control-assets-utils';
import { Route as ControlRoute } from './route';

const ControlAssetsPage = () => {
  const { capability } = ControlRoute.useLoaderData();
  // The tab leading here exists for a control an injector reads, so a bookmarked address on any
  // other must not resurrect a page with nothing to measure.
  if (!isMeasuredControl(capability)) {
    return <Navigate from="/$tenantId/{-$organizationId}/controls/$controlId" to="overview" replace />;
  }
  return <ControlAssets capabilityId={capability.id} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/controls/$controlId/assets')({
  validateSearch: controlAssetsListSearchSchema,
  search: { middlewares: [stripSearchParams(CONTROL_ASSETS_LIST_SEARCH_DEFAULTS)] },
  loader: () => ({ crumb: t`Assets` }),
  component: ControlAssetsPage,
});
