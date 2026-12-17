import { createFileRoute, Outlet, stripSearchParams } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { ControlFindingsTab } from '../../../../../../../features/controls/capability/components/control-findings-tab';
import { CONTROL_FINDINGS_LIST_SEARCH_DEFAULTS, controlFindingsListSearchSchema } from '../../../../../../../features/controls/capability/control-findings-list-search';
import { Route as ControlRoute } from '../route';

const ControlFindingsPage = () => {
  const { capability } = ControlRoute.useLoaderData();
  return (
    <ControlFindingsTab capability={capability}>
      <Outlet />
    </ControlFindingsTab>
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/controls/$controlId/findings')({
  validateSearch: controlFindingsListSearchSchema,
  search: { middlewares: [stripSearchParams(CONTROL_FINDINGS_LIST_SEARCH_DEFAULTS)] },
  loader: () => ({ crumb: t`Findings` }),
  component: ControlFindingsPage,
});
