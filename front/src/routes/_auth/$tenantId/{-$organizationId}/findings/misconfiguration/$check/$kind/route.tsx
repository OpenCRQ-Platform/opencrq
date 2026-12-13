import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { MISCONFIGURATION_CHECK_VALUES, MISCONFIGURATION_DETAIL_MAX_LENGTH, MISCONFIGURATION_KIND_VALUES } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound, Outlet } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { EntityUnavailable } from '../../../../../../../../components/layout';
import { RouteTabs } from '../../../../../../../../components/shared';
import { configurationCheckName } from '../../../../../../../../features/finding-detail/misconfiguration-vocabulary';
import { UniqueMisconfigurationFindingHeader } from '../../../../../../../../features/unique-misconfiguration-finding';
import { readByAddress, trpcClient, useTRPC } from '../../../../../../../../lib';

const UNIQUE_MISCONFIGURATION_FINDING_ROUTE = '/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind';

const isCheck = (value: string): value is MisconfigurationCheck => (MISCONFIGURATION_CHECK_VALUES as ReadonlyArray<string>).includes(value);

const isKind = (value: string): value is MisconfigurationKind => (MISCONFIGURATION_KIND_VALUES as ReadonlyArray<string>).includes(value);

const uniqueMisconfigurationSearchSchema = z.object({
  // Never caught to undefined: a wording dropped would open the group of findings that carry none.
  detail: z.string().optional(),
});

const isDetail = (detail: string): boolean => detail.length > 0 && detail.length <= MISCONFIGURATION_DETAIL_MAX_LENGTH;

const UniqueMisconfigurationFindingLayout = () => {
  const trpc = useTRPC();
  const { organizationId } = Route.useParams();
  const { finding: initialData } = Route.useLoaderData();
  const { data: finding } = useQuery(trpc.findingScore.getUniqueMisconfigurationFinding.queryOptions(
    { check: initialData.check, kind: initialData.kind, detail: initialData.detail, organizationId: organizationId ?? null },
    { initialData },
  ));

  const tabs = [
    { key: 'overview', label: t`Overview`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'overview', search: true }) },
    { key: 'mapping', label: t`Mapping`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'mapping', search: true }) },
    { key: 'assets', label: t`Assets`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'assets', search: true }) },
    { key: 'events', label: t`Events`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'events', search: true }) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <UniqueMisconfigurationFindingHeader
        kind={finding.kind}
        detail={finding.detail}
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

const UniqueMisconfigurationFindingNotFound = () => (
  <EntityUnavailable
    title={t`Finding unavailable`}
    description={t`This finding has been deleted or is no longer accessible.`}
    listLabel={t`See all unique findings`}
    listLink={linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: '../../../unique' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind')({
  validateSearch: uniqueMisconfigurationSearchSchema,
  loaderDeps: ({ search }) => ({ detail: search.detail ?? null }),
  loader: async ({ params, deps }) => {
    if (!isCheck(params.check) || !isKind(params.kind) || (deps.detail !== null && !isDetail(deps.detail))) {
      throw notFound();
    }
    const finding = await readByAddress(trpcClient.findingScore.getUniqueMisconfigurationFinding.query({
      check: params.check,
      kind: params.kind,
      detail: deps.detail,
      organizationId: params.organizationId ?? null,
    }));
    if (!finding) {
      throw notFound();
    }
    return { finding, crumb: deps.detail ?? configurationCheckName(params.kind) };
  },
  notFoundComponent: UniqueMisconfigurationFindingNotFound,
  component: UniqueMisconfigurationFindingLayout,
});
