import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { DefinitionMappingTab } from '../../../../../../../../features/definition-mapping';
import { Route as UniqueMisconfigurationFindingRoute } from './route';

const UniqueMisconfigurationFindingMappingTab = () => {
  const { finding } = UniqueMisconfigurationFindingRoute.useLoaderData();
  return (
    <DefinitionMappingTab
      address={{ type: 'misconfiguration', check: finding.check, kind: finding.kind, detail: finding.detail }}
      groupsExpectations={false}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind/mapping')({
  loader: () => ({ crumb: t`Mapping` }),
  component: UniqueMisconfigurationFindingMappingTab,
});
