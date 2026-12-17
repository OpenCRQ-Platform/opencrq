import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound, Outlet, redirect } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { EntityUnavailable } from '../../../../../../../../components/layout';
import { RouteTabs } from '../../../../../../../../components/shared';
import { parseVulnerabilityToken, vulnerabilityFilterLabel } from '../../../../../../../../features/findings-home/vulnerability-filter-utils';
import { canonicalExternalIdHref } from '../../../../../../../../features/mitre-attack/external-id-path-utils';
import { UniqueTechniqueFindingHeaderPanel } from '../../../../../../../../features/unique-technique-finding';
import { readByAddress, trpcClient, useTRPC } from '../../../../../../../../lib';

const UNIQUE_TECHNIQUE_FINDING_ROUTE = '/$tenantId/{-$organizationId}/findings/attack_simulation/$externalId/$expectationType';

const UniqueTechniqueFindingLayout = () => {
  const trpc = useTRPC();
  const { tenantId, organizationId } = Route.useParams();
  const { finding: initialData } = Route.useLoaderData();
  const { data: finding } = useQuery(trpc.findingScore.getUniqueTechniqueFinding.queryOptions(
    { externalId: initialData.externalId, expectationType: initialData.expectationType, organizationId: organizationId ?? null },
    { initialData },
  ));
  const { data: reading } = useQuery(trpc.controlValidation.getUniqueTechniqueFindingReading.queryOptions({
    externalId: initialData.externalId,
    expectationType: initialData.expectationType,
    organizationId: organizationId ?? null,
  }));

  if (!finding) {
    throw notFound();
  }

  const tabs = [
    { key: 'overview', label: t`Overview`, linkOption: linkOptions({ from: UNIQUE_TECHNIQUE_FINDING_ROUTE, to: 'overview' }) },
    { key: 'mapping', label: t`Mapping`, linkOption: linkOptions({ from: UNIQUE_TECHNIQUE_FINDING_ROUTE, to: 'mapping' }) },
    { key: 'assets', label: t`Assets`, linkOption: linkOptions({ from: UNIQUE_TECHNIQUE_FINDING_ROUTE, to: 'assets' }) },
    { key: 'events', label: t`Events`, linkOption: linkOptions({ from: UNIQUE_TECHNIQUE_FINDING_ROUTE, to: 'events' }) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <UniqueTechniqueFindingHeaderPanel
        tenantId={tenantId}
        externalId={finding.externalId}
        name={finding.name}
        expectationType={finding.expectationType}
        affectedAssetCount={finding.affectedAssetCount}
        sources={finding.sources}
        reading={reading}
      />
      <RouteTabs tabs={tabs} />
      <Outlet />
    </div>
  );
};

const UniqueTechniqueFindingNotFound = () => (
  <EntityUnavailable
    title={t`Finding unavailable`}
    description={t`This finding has been deleted or is no longer accessible.`}
    listLabel={t`See all unique findings`}
    listLink={linkOptions({ from: UNIQUE_TECHNIQUE_FINDING_ROUTE, to: '../../../unique' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/attack_simulation/$externalId/$expectationType')({
  beforeLoad: ({ params, location }) => {
    const href = canonicalExternalIdHref(location, params.externalId);
    if (href !== null) {
      throw redirect({ href, replace: true });
    }
  },
  loader: async ({ params }) => {
    const filter = parseVulnerabilityToken(`${params.externalId}:${params.expectationType}`);
    if (filter?.kind !== 'technique') {
      throw notFound();
    }
    const finding = await readByAddress(trpcClient.findingScore.getUniqueTechniqueFinding.query({
      externalId: filter.externalId,
      expectationType: filter.expectationType,
      organizationId: params.organizationId ?? null,
    }));
    if (!finding) {
      throw notFound();
    }
    return { finding, crumb: vulnerabilityFilterLabel(filter) };
  },
  notFoundComponent: UniqueTechniqueFindingNotFound,
  component: UniqueTechniqueFindingLayout,
});
