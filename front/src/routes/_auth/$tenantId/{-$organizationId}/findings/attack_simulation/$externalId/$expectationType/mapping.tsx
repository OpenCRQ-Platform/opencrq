import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { DefinitionMappingTab } from '../../../../../../../../features/definition-mapping';
import { Route as UniqueTechniqueFindingRoute } from './route';

const UniqueTechniqueFindingMappingTab = () => {
  const { finding } = UniqueTechniqueFindingRoute.useLoaderData();
  return (
    <DefinitionMappingTab
      address={{ type: 'technique', externalId: finding.externalId, expectationType: finding.expectationType }}
      groupsExpectations
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/attack_simulation/$externalId/$expectationType/mapping')({
  loader: () => ({ crumb: t`Mapping` }),
  component: UniqueTechniqueFindingMappingTab,
});
