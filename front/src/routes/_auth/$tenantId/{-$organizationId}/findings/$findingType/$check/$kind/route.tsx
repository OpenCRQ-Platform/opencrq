import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { MISCONFIGURATION_CHECK_VALUES, MISCONFIGURATION_DETAIL_MAX_LENGTH, MISCONFIGURATION_KIND_VALUES } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound, Outlet, redirect } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import type { MisconfigurationKindRef } from '../../../../../../../../features/finding-detail/check-ref';
import { EntityUnavailable } from '../../../../../../../../components/layout';
import { RouteTabs } from '../../../../../../../../components/shared';
import { checkRefInput } from '../../../../../../../../features/finding-detail/check-ref';
import { configurationCheckName } from '../../../../../../../../features/finding-detail/misconfiguration-vocabulary';
import { UniqueMisconfigurationFindingHeader } from '../../../../../../../../features/unique-misconfiguration-finding';
import { canonicalCheckHref } from '../../../../../../../../features/unique-misconfiguration-finding/unique-check-address';
import { readByAddress, trpcClient, useTRPC } from '../../../../../../../../lib';

const UNIQUE_MISCONFIGURATION_FINDING_ROUTE = '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind';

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
  const { finding: initialData, checkRef, name } = Route.useLoaderData();
  const { data } = useQuery(trpc.findingScore.getUniqueMisconfigurationFinding.queryOptions(
    { ...checkRefInput(checkRef), organizationId: organizationId ?? null },
    { initialData },
  ));
  // A finding purged while its page is open keeps showing until the page is left.
  const finding = data ?? initialData;

  const tabs = [
    { key: 'overview', label: t`Overview`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'overview', search: true }) },
    { key: 'mapping', label: t`Mapping`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'mapping', search: true }) },
    { key: 'assets', label: t`Assets`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'assets', search: true }) },
    { key: 'events', label: t`Events`, linkOption: linkOptions({ from: UNIQUE_MISCONFIGURATION_FINDING_ROUTE, to: 'events', search: true }) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <UniqueMisconfigurationFindingHeader
        checkRef={checkRef}
        name={name}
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

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind')({
  validateSearch: uniqueMisconfigurationSearchSchema,
  beforeLoad: ({ params, location }) => {
    const href = isCheck(params.check) && isKind(params.kind) ? canonicalCheckHref(location, params.findingType, params.check, params.kind) : null;
    if (href !== null) {
      throw redirect({ href, replace: true });
    }
  },
  loaderDeps: ({ search }) => ({ detail: search.detail ?? null }),
  loader: async ({ params, deps }) => {
    if (!isCheck(params.check) || !isKind(params.kind) || params.findingType !== 'misconfiguration' || (deps.detail !== null && !isDetail(deps.detail))) {
      throw notFound();
    }
    const checkRef: MisconfigurationKindRef = { check: params.check, kind: params.kind, detail: deps.detail };
    const finding = await readByAddress(trpcClient.findingScore.getUniqueMisconfigurationFinding.query({
      ...checkRefInput(checkRef),
      organizationId: params.organizationId ?? null,
    }));
    if (!finding) {
      throw notFound();
    }
    const name = deps.detail ?? configurationCheckName(params.kind);
    return { finding, checkRef, name, crumb: name };
  },
  notFoundComponent: UniqueMisconfigurationFindingNotFound,
  component: UniqueMisconfigurationFindingLayout,
});
