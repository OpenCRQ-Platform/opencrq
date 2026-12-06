import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { ControlPoints } from '../../../../../../features/controls/capability/components/control-points';
import { controlPointsSearchSchema } from '../../../../../../features/controls/capability/control-points-list-search';
import { isMeasuredControl } from '../../../../../../features/controls/capability/utils/control-assets-utils';
import { Route as ControlRoute } from './route';

const ControlPointsPage = () => {
  const { capability } = ControlRoute.useLoaderData();
  const { point } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  // The tab leading here exists for a control an injector reads, so a bookmarked address on any
  // other must not resurrect a page with nothing to measure.
  if (!isMeasuredControl(capability)) {
    return <Navigate from="/$tenantId/{-$organizationId}/controls/$controlId" to="overview" replace />;
  }
  return (
    <ControlPoints
      capability={capability}
      openPointId={point}
      onOpenPoint={(rowId) => void navigate({ search: { point: rowId }, replace: true })}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/controls/$controlId/control-points')({
  validateSearch: controlPointsSearchSchema,
  loader: () => ({ crumb: t`Control points` }),
  component: ControlPointsPage,
});
