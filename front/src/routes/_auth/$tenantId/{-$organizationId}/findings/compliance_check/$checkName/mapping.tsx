import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { DefinitionMappingTab } from '../../../../../../../features/definition-mapping';
import { Route as UniqueComplianceCheckRoute } from './route';

const UniqueComplianceCheckMappingTab = () => {
  const { checkRef } = UniqueComplianceCheckRoute.useLoaderData();
  return <DefinitionMappingTab address={{ type: 'check', checkName: checkRef.checkName }} groupsExpectations={false} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/compliance_check/$checkName/mapping')({
  loader: () => ({ crumb: t`Mapping` }),
  component: UniqueComplianceCheckMappingTab,
});
