import { t } from '@lingui/core/macro';
import { useNavigate } from '@tanstack/react-router';
import type { AssetCategory, AssetCriticality, AssetRelationKind, AssetRelationSource, AssetSubcategory, DerivedCriticality } from '@app/module/client';
import type { FunctionComponent, ReactElement } from 'react';
import type { AssetRelationDirection } from '../asset-relations-utils';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { Text } from '@filigran/design-system';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { AssetName } from '../../../components/shared/asset-name';
import { useTenant } from '../../../providers/tenant-provider';
import { formatDate, getAssetCategoryLabel, getAssetSubcategoryLabel } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { assetRelationGroupLabel, assetRelationSourceLabel } from '../asset-relation-labels';
import { groupAssetRelations } from '../asset-relations-utils';
import { ShownCriticality } from './asset-chips';

export interface AssetRelationEntry {
  id: string,
  kind: AssetRelationKind,
  direction: AssetRelationDirection,
  source: AssetRelationSource,
  lastReportedAt: Date | string,
  otherAsset: {
    id: string,
    name: string | null,
    derivedName: string | null,
    categoryId: AssetCategory,
    subcategoryId: AssetSubcategory | null,
    criticality: AssetCriticality,
    derivedCriticality: DerivedCriticality,
  },
}

const groupKey = (relation: Pick<AssetRelationEntry, 'kind' | 'direction'>): string => `${relation.kind}:${relation.direction}`;

const familyOf = ({ otherAsset }: AssetRelationEntry): string => [
  getAssetCategoryLabel(otherAsset.categoryId),
  otherAsset.subcategoryId === null ? null : getAssetSubcategoryLabel(otherAsset.subcategoryId),
].filter((label): label is string => label !== null).join(' · ');

const unnamedAsset = (): string => t`Unnamed asset`;

export const AssetRelationsCard: FunctionComponent<{ relations: ReadonlyArray<AssetRelationEntry> }> = ({ relations }) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const groups = groupAssetRelations(relations);
  const nameOf = ({ otherAsset }: AssetRelationEntry): string => assetNameText({ name: otherAsset.name, derivedName: otherAsset.derivedName }, unnamedAsset());

  const columns: Array<ColumnDefWithOptionsHeader<AssetRelationEntry, unknown>> = [
    {
      id: 'asset',
      header: t`Asset`,
      accessorFn: nameOf,
      cell: ({ row }): ReactElement => (
        <span className="block min-w-0 truncate font-medium">
          <AssetName name={row.original.otherAsset.name} derivedName={row.original.otherAsset.derivedName} />
        </span>
      ),
    },
    {
      id: 'family',
      header: t`Category`,
      accessorFn: familyOf,
    },
    {
      id: 'source',
      header: t`Source`,
      accessorFn: (relation) => assetRelationSourceLabel(relation.source),
    },
    {
      id: 'lastSeen',
      header: t`Last seen`,
      accessorFn: (relation) => new Date(relation.lastReportedAt).getTime(),
      cell: ({ row }): ReactElement => <span>{formatDate(row.original.lastReportedAt)}</span>,
    },
    {
      id: 'criticality',
      header: t`Criticality`,
      accessorFn: (relation) => relation.otherAsset.criticality,
      cell: ({ row }): ReactElement => (
        <ShownCriticality criticality={row.original.otherAsset.criticality} derived={row.original.otherAsset.derivedCriticality} />
      ),
    },
  ];

  return (
    <DataPageLayout
      data={[...relations]}
      columns={columns}
      storageKey="asset-relations"
      onClickRow={({ original }) => {
        void navigate({
          to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId',
          params: { tenantId, supportingAssetId: original.otherAsset.id },
        });
      }}
      search={{
        placeholder: t`Search relations...`,
        texts: (relation) => [nameOf(relation), familyOf(relation), assetRelationSourceLabel(relation.source), assetRelationGroupLabel(relation.kind, relation.direction)],
      }}
      rowGroups={{
        groupOf: groupKey,
        order: groups.map(groupKey),
        renderHeader: (key) => {
          const group = groups.find((candidate) => groupKey(candidate) === key);
          return <Text as="span" variant="content-compact" className="text-muted-foreground uppercase">{group === undefined ? '' : assetRelationGroupLabel(group.kind, group.direction)}</Text>;
        },
      }}
    />
  );
};
