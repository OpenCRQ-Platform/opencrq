import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { MISCONFIGURATION_CHECK_VALUES, MISCONFIGURATION_KIND_VALUES } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound, Outlet } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { EntityUnavailable } from '../../../../../../../../components/layout';
import { RouteTabs } from '../../../../../../../../components/shared';
import { misconfigurationKindLabel } from '../../../../../../../../features/finding-detail/misconfiguration-vocabulary';
import { UniqueMisconfigurationFindingHeader } from '../../../../../../../../features/unique-misconfiguration-finding';
import { readByAddress, trpcClient, useTRPC } from '../../../../../../../../lib';

const UNIQUE_MISCONFIGURATION_FINDING_ROUTE = '/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind';

const isCheck = (value: string): value is MisconfigurationCheck => (MISCONFIGURATION_CHECK_VALUES as ReadonlyArray<string>).includes(value);

const isKind = (value: string): value is MisconfigurationKind => (MISCONFIGURATION_KIND_VALUES as ReadonlyArray<string>).includes(value);

const UniqueMisconfigurationFindingLayout = () => {
  const trpc = useTRPC();
  const { tenantId, organizationId } = Route.useParams();
  const { finding: initialData } = Route.useLoaderData();
  const { data: finding } = useQuery(trpc.findingScore.getUniqueMisconfigurationFinding.queryOptions(
    { check: initialData.check, kind: initialData.kind, organizationId: organizationId ?? null },
    { initialData },
  ));

  const tabs = [
    { key: 'overview', label: t`Overview`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'overview' }) },
    { key: 'assets', label: t`Assets`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'assets' }) },
    { key: 'events', label: t`Events`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'events' }) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <UniqueMisconfigurationFindingHeader
        tenantId={tenantId}
        organizationId={organizationId ?? null}
        check={finding.check}
        kind={finding.kind}
        affectedAssetCount={finding.affectedAssetCount}
        thirdPartyAssetCount={finding.thirdPartyAssetCount}
        sources={finding.sources}
        latestEvidenceId={finding.latestEvidenceId}
      />
      <RouteTabs tabs={tabs} />
      <Outlet />
    </div>
  );
};

const UniqueMisconfigurationFindingNotFound = () => (
  <EntityUnavailable
    title={t`Finding unavailable`}
    description={t`This finding has been deleted or is no longer accessible.`}
    listLabel={t`See all unique findings`}
    listLink={linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: '../../../unique' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind')({
  loader: async ({ params }) => {
    if (!isCheck(params.check) || !isKind(params.kind)) {
      throw notFound();
    }
    const finding = await readByAddress(trpcClient.findingScore.getUniqueMisconfigurationFinding.query({
      check: params.check,
      kind: params.kind,
      organizationId: params.organizationId ?? null,
    }));
    if (!finding) {
      throw notFound();
    }
    return { finding, crumb: misconfigurationKindLabel(params.kind) };
  },
  notFoundComponent: UniqueMisconfigurationFindingNotFound,
  component: UniqueMisconfigurationFindingLayout,
});
