import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { createFileRoute, linkOptions, notFound } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Text } from '@filigran/design-system';
import { DescriptionField, DetailPageLayout, SectionCard } from '../../../../../../../components/shared';
import { readByAddress, trpcClient, useTRPC } from '../../../../../../../lib';
import { businessResourceName, businessResourcePickerLine } from '../../../../../../../features/business-value-categories';
import { EntityUnavailable } from '../../../../../../../components/layout';

const BusinessValueCategoryDetail = () => {
  const trpc = useTRPC();
  const { businessValueCategory: initialData } = Route.useLoaderData();

  const { data: businessValueCategory } = useQuery(trpc.businessValueCategories.getBusinessValueCategory.queryOptions(
    { id: initialData.id },
    { initialData },
  ));

  if (!businessValueCategory) {
    throw notFound();
  }

  return (
    <DetailPageLayout title={businessResourceName(businessValueCategory)}>
      <SectionCard title={t`Details`}>
        <DescriptionField title={t`Description`} value={businessResourcePickerLine(businessValueCategory)} />
      </SectionCard>

      <Text variant="content-compact" className="text-default-secondary">
        <Trans>Business resources are platform reference data and cannot be edited.</Trans>
      </Text>
    </DetailPageLayout>
  );
};

const BusinessValueCategoryNotFound = () => (
  <EntityUnavailable
    title={t`Business resource unavailable`}
    description={t`This business resource has been deleted or is no longer accessible.`}
    listLabel={t`See all business resources`}
    listLink={linkOptions({ from: '/$tenantId/{-$organizationId}/settings/taxonomies/business-value-categories/$businessValueCategoryId', to: '..' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/settings/taxonomies/business-value-categories/$businessValueCategoryId')({
  loader: async ({ params }) => {
    const businessValueCategory = await readByAddress(trpcClient.businessValueCategories.getBusinessValueCategory.query({
      id: params.businessValueCategoryId,
    }));
    if (!businessValueCategory) {
      throw notFound();
    }
    return { businessValueCategory, crumb: businessResourceName(businessValueCategory) };
  },
  component: BusinessValueCategoryDetail,
  notFoundComponent: BusinessValueCategoryNotFound,
});
