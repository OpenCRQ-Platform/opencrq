import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { DefinitionMappingTab } from '../../../../../../../../features/definition-mapping';
import { Route as UniqueMisconfigurationFindingRoute } from './route';

const UniqueMisconfigurationFindingMappingTab = () => {
  const { checkRef } = UniqueMisconfigurationFindingRoute.useLoaderData();
  return (
    <DefinitionMappingTab
      address={{ type: 'misconfiguration', check: checkRef.check, kind: checkRef.kind, detail: checkRef.detail }}
      groupsExpectations={false}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/mapping')({
  loader: () => ({ crumb: t`Mapping` }),
  component: UniqueMisconfigurationFindingMappingTab,
});
