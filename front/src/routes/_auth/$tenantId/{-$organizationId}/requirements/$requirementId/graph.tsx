import { t } from '@lingui/core/macro';
import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import { RequirementGraphTab } from '../../../../../../features';
import {
  REQUIREMENT_GRAPH_LIST_SEARCH_DEFAULTS,
  requirementGraphListSearchSchema,
} from '../../../../../../features/requirements/requirement-graph-list-search';
import { Route as RequirementRoute } from '../$requirementId';

const RequirementGraphPage = () => {
  const { requirement } = RequirementRoute.useLoaderData();
  return <RequirementGraphTab requirementId={requirement.id} organizationId={requirement.organizationId} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/requirements/$requirementId/graph')({
  validateSearch: requirementGraphListSearchSchema,
  search: { middlewares: [stripSearchParams(REQUIREMENT_GRAPH_LIST_SEARCH_DEFAULTS)] },
  loader: () => ({ crumb: t`Graph` }),
  component: RequirementGraphPage,
});
