import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { UniqueTechniqueOverview } from '../../../../../../../../features/unique-technique-finding';
import { useTRPC } from '../../../../../../../../lib';
import { Route as UniqueTechniqueFindingRoute } from './route';

const UniqueTechniqueFindingOverview = () => {
  const trpc = useTRPC();
  const { tenantId, organizationId } = Route.useParams();
  const { finding: initialData } = UniqueTechniqueFindingRoute.useLoaderData();
  const { data: finding } = useQuery(trpc.findingScore.getUniqueTechniqueFinding.queryOptions(
    { externalId: initialData.externalId, expectationType: initialData.expectationType, organizationId: organizationId ?? null },
    { initialData },
  ));
  const { data: reading } = useQuery(trpc.controlValidation.getUniqueTechniqueFindingReading.queryOptions({
    externalId: initialData.externalId,
    expectationType: initialData.expectationType,
    organizationId: organizationId ?? null,
  }));

  if (!finding || !reading) {
    return null;
  }

  return <UniqueTechniqueOverview tenantId={tenantId} finding={finding} reading={reading} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/attack_simulation/$externalId/$expectationType/overview')({
  loader: () => ({ crumb: t`Overview` }),
  component: UniqueTechniqueFindingOverview,
});
