import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { RequirementDrawer } from '../../../../../../features/requirements/components/requirement-drawer';
import { RequirementPage } from '../../../../../../features/requirements/components/requirement-page';
import {
  REQUIREMENT_PAGE_LIST_SEARCH_DEFAULTS,
  requirementPageListSearchSchema,
} from '../../../../../../features/requirements/requirement-page-list-search';
import { useTRPC } from '../../../../../../lib';
import { Route as RequirementRoute } from '../$requirementId';

const RequirementDetailPage = () => {
  const trpc = useTRPC();
  const { requirement: initialData } = RequirementRoute.useLoaderData();
  const [isEditing, setIsEditing] = useState(false);
  const { data: requirement } = useQuery(trpc.requirements.getRequirement.queryOptions({ id: initialData.id }, { initialData }));
  if (!requirement) {
    return null;
  }
  return (
    <>
      <RequirementPage requirement={requirement} onEdit={() => setIsEditing(true)} />
      {isEditing && (
        <RequirementDrawer organizationId={requirement.organizationId} requirement={requirement} open onClose={() => setIsEditing(false)} />
      )}
    </>
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/requirements/$requirementId/')({
  validateSearch: requirementPageListSearchSchema,
  search: { middlewares: [stripSearchParams(REQUIREMENT_PAGE_LIST_SEARCH_DEFAULTS)] },
  component: RequirementDetailPage,
});
