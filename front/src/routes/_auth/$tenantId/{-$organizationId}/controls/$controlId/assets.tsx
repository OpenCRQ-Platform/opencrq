import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { ControlAssets } from '../../../../../../features/controls/capability/components/control-assets';
import { CONTROL_ASSETS_LIST_SEARCH_DEFAULTS, controlAssetsListSearchSchema } from '../../../../../../features/controls/capability/control-assets-list-search';
import { Route as ControlRoute } from './route';

const ControlAssetsPage = () => {
  const { capability } = ControlRoute.useLoaderData();
  return <ControlAssets capability={capability} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/controls/$controlId/assets')({
  validateSearch: controlAssetsListSearchSchema,
  search: { middlewares: [stripSearchParams(CONTROL_ASSETS_LIST_SEARCH_DEFAULTS)] },
  loader: () => ({ crumb: t`Assets` }),
  component: ControlAssetsPage,
});
