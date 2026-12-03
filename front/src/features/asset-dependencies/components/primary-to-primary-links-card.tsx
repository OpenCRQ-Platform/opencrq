import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { includesFolded } from '@app/utils/text-fold';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { Text } from '@filigran/design-system';
import { DebouncedSearchField, TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { resolveOptionFilter } from '../../../utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { primaryAssetDependenciesListSearchSchema } from '../primary-asset-dependencies-list-search';
import { ANY_RESOURCE_TYPE, filterLinksByResourceType, resourceTypeOptions } from '../primary-to-primary-links-utils';
import { LinksFrame } from './links-frame';

interface PrimaryToPrimaryLinkRow {
  id: string,
  direction: 'provides' | 'depends',
  relatedAssetId: string,
  relatedAssetName: string,
  strength: PrimaryToPrimaryLinkStrength,
  dependencyResourceTypeId: string | null,
  dependencyResourceTypeName: string | null,
}

const STRENGTH_ORDER: Record<PrimaryToPrimaryLinkStrength, number> = { critical: 0, important: 1, minor: 2, unknown: 3 };

interface PrimaryToPrimaryLinksCardProps {
  primaryAssetId: string,
  /** Drops the card's own title, for a page section that titles it. */
  bare?: boolean,
}

export const PrimaryToPrimaryLinksCard: FunctionComponent<PrimaryToPrimaryLinksCardProps> = ({ primaryAssetId, bare }) => {
  const trpc = useTRPC();
  const { tenantId } = useTenant();
  const navigate = useNavigate();
  const { organizationId } = useParams({ strict: false });
  const { filters, setFilters } = useUrlListFilters(primaryAssetDependenciesListSearchSchema);

  const { data: links } = useQuery(trpc.assetDependencies.getPrimaryToPrimaryLinks.queryOptions({ primaryAssetId }));
  const options = links === undefined ? undefined : resourceTypeOptions(links);
  const resourceType = resolveOptionFilter(filters.resourceType, options?.map((option) => option.value), ANY_RESOURCE_TYPE);
  const search = filters.primaryLinksSearch;
  const rows = filterLinksByResourceType(links ?? [], resourceType).filter((link) => search === '' || [
    link.relatedAssetName,
    link.direction === 'depends' ? t`Depends on` : t`Supports`,
    getLinkStrengthLabel(link.strength),
    link.dependencyResourceTypeName,
  ].some((text) => includesFolded(text, search)));

  const noType = t`No type`;
  const optionLabel = (name: string | null) => name ?? noType;
  const pickedLabel = options?.find((option) => option.value === resourceType)?.name;

  const columns: Array<ColumnDefWithOptionsHeader<PrimaryToPrimaryLinkRow, unknown>> = [
    {
      id: 'relationship',
      header: t`Relationship`,
      accessorFn: (link) => link.direction,
      size: 180,
      cell: ({ row }): ReactElement => (
        <span className="flex items-center gap-1.5">
          <span className="text-muted-foreground">{row.original.direction === 'depends' ? '←' : '→'}</span>
          <span>{row.original.direction === 'depends' ? t`Depends on` : t`Supports`}</span>
        </span>
      ),
    },
    {
      id: 'relatedAsset',
      header: t`Primary asset`,
      size: 380,
      accessorFn: (link) => link.relatedAssetName,
      cell: ({ row }): ReactElement => <CutText value={row.original.relatedAssetName} className="font-medium" />,
    },
    {
      id: 'strength',
      header: t({ message: 'Strength', context: 'of a dependency' }),
      accessorFn: (link) => STRENGTH_ORDER[link.strength],
      size: 140,
      cell: ({ row }): ReactElement => <span>{getLinkStrengthLabel(row.original.strength)}</span>,
    },
    {
      id: 'resourceType',
      header: t`Runs through`,
      accessorFn: (link) => link.dependencyResourceTypeName ?? '',
      size: 220,
      cell: ({ row }): ReactElement => (row.original.dependencyResourceTypeName === null
        ? <EmptyValue />
        : <CutText value={row.original.dependencyResourceTypeName} />),
    },
  ];

  return (
    <LinksFrame bare={bare === true} title={t`Primary-to-Primary Dependencies`}>
      <TooltipHintProvider>
        <DataPageLayout
          data={rows}
          columns={columns}
          storageKey="primary-to-primary-links"
          fixedColumnWidths
          onClickRow={({ original }) => {
            void navigate({
              to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId',
              params: { tenantId, organizationId, primaryAssetId: original.relatedAssetId },
            });
          }}
          isLoading={links === undefined}
          emptyState={<Text variant="content-compact" className="text-default-secondary"><Trans>No dependency between primary assets.</Trans></Text>}
          leftHeaderContent={(
            <>
              <DebouncedSearchField
                placeholder={t`Search dependencies...`}
                value={search}
                onCommit={(next) => setFilters({ primaryLinksSearch: next })}
                clearLabel={t`Clear search`}
                className="w-80"
              />
              <FilterPill
                label={t`Runs through`}
                valueLabel={resourceType === ANY_RESOURCE_TYPE ? undefined : optionLabel(pickedLabel ?? null)}
              >
                <FilterPillItem selected={resourceType === ANY_RESOURCE_TYPE} onSelect={() => setFilters({ resourceType: ANY_RESOURCE_TYPE })}>
                  <Trans>All resource types</Trans>
                </FilterPillItem>
                {(options ?? []).map((option) => (
                  <FilterPillItem
                    key={option.value}
                    selected={resourceType === option.value}
                    onSelect={() => setFilters({ resourceType: option.value })}
                  >
                    {optionLabel(option.name)}
                  </FilterPillItem>
                ))}
              </FilterPill>
            </>
          )}
          callerFilters={{
            active: search !== '' || resourceType !== ANY_RESOURCE_TYPE,
            onClearAll: () => setFilters({ primaryLinksSearch: '', resourceType: ANY_RESOURCE_TYPE }),
          }}
        />
      </TooltipHintProvider>
    </LinksFrame>
  );
};
