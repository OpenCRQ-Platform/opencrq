import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound, Outlet } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { CheckNameRef } from '../../../../../../../features/finding-detail/check-ref';
import { EntityUnavailable } from '../../../../../../../components/layout';
import { RouteTabs } from '../../../../../../../components/shared';
import { checkRefInput, foldCheckName } from '../../../../../../../features/finding-detail/check-ref';
import { UniqueMisconfigurationFindingHeader } from '../../../../../../../features/unique-misconfiguration-finding';
import { readByAddress, trpcClient, useTRPC } from '../../../../../../../lib';

const UNIQUE_COMPLIANCE_CHECK_ROUTE = '/$tenantId/{-$organizationId}/findings/compliance_check/$checkName';

const UniqueComplianceCheckLayout = () => {
  const trpc = useTRPC();
  const { organizationId } = Route.useParams();
  const { finding: initialData, checkRef } = Route.useLoaderData();
  const { data } = useQuery(trpc.findingScore.getUniqueMisconfigurationFinding.queryOptions(
    { ...checkRefInput(checkRef), organizationId: organizationId ?? null },
    { initialData },
  ));
  // A check purged while its page is open keeps showing until the page is left.
  const finding = data ?? initialData;

  const tabs = [
    { key: 'overview', label: t`Overview`, linkOption: linkOptions({ from: UNIQUE_COMPLIANCE_CHECK_ROUTE, to: 'overview' }) },
    { key: 'mapping', label: t`Mapping`, linkOption: linkOptions({ from: UNIQUE_COMPLIANCE_CHECK_ROUTE, to: 'mapping' }) },
    { key: 'assets', label: t`Assets`, linkOption: linkOptions({ from: UNIQUE_COMPLIANCE_CHECK_ROUTE, to: 'assets' }) },
    { key: 'events', label: t`Events`, linkOption: linkOptions({ from: UNIQUE_COMPLIANCE_CHECK_ROUTE, to: 'events' }) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <UniqueMisconfigurationFindingHeader
        checkRef={checkRef}
        name={finding.name ?? checkRef.checkName}
        affectedAssetCount={finding.affectedAssetCount}
        passedAssetCount={finding.passedAssetCount}
        thirdPartyAssetCount={finding.thirdPartyAssetCount}
        sources={finding.sources}
      />
      <RouteTabs tabs={tabs} />
      <Outlet />
    </div>
  );
};

const UniqueComplianceCheckNotFound = () => (
  <EntityUnavailable
    title={t`Finding unavailable`}
    description={t`This finding has been deleted or is no longer accessible.`}
    listLabel={t`See all unique findings`}
    listLink={linkOptions({ from: UNIQUE_COMPLIANCE_CHECK_ROUTE, to: '../../unique' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/compliance_check/$checkName')({
  loader: async ({ params }) => {
    const checkRef: CheckNameRef = { checkName: foldCheckName(params.checkName) };
    const finding = await readByAddress(trpcClient.findingScore.getUniqueMisconfigurationFinding.query({
      ...checkRefInput(checkRef),
      organizationId: params.organizationId ?? null,
    }));
    if (!finding) {
      throw notFound();
    }
    return { finding, checkRef, crumb: finding.name ?? checkRef.checkName };
  },
  notFoundComponent: UniqueComplianceCheckNotFound,
  component: UniqueComplianceCheckLayout,
});
