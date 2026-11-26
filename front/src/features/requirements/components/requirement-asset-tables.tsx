import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { RequirementGraphLink } from '../../asset-dependencies/primary-asset-graph-utils';
import type { AssetPuttingAtStake } from '../requirement-reach-utils';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTenant } from '../../../providers/tenant-provider';
import { distanceText, reachText, targetingWay, weakestText } from '../../asset-dependencies/requirement-layer-labels';
import { weakestLinkSortKey } from '../../asset-dependencies/stake-table-utils';

interface TablesProps {
  nameOf: (assetId: string) => string,
  organizationId: string,
}

const PrimaryAssetLink: FunctionComponent<{ id: string, name: string, organizationId: string }> = ({ id, name, organizationId }) => {
  const { tenantId } = useTenant();
  return (
    <Link
      to="/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId"
      params={{ tenantId, organizationId, primaryAssetId: id }}
      className="font-medium text-primary hover:underline"
    >
      {name}
    </Link>
  );
};

export const RequirementTargetsTable: FunctionComponent<TablesProps & { targets: ReadonlyArray<RequirementGraphLink> }> = ({ targets, nameOf, organizationId }) => {
  const rows = [...targets];
  const columns: Array<ColumnDefWithOptionsHeader<RequirementGraphLink, unknown>> = [
    {
      id: 'name',
      header: t`Primary asset`,
      size: 240,
      accessorFn: (row) => nameOf(row.target),
      cell: ({ row }): ReactElement => <PrimaryAssetLink id={row.original.target} name={nameOf(row.original.target)} organizationId={organizationId} />,
    },
    {
      id: 'targeted',
      header: t`Targeted`,
      accessorFn: (row) => targetingWay(row),
    },
  ];
  return (
    <DataPageLayout
      data={rows}
      columns={columns}
      storageKey="requirement-targets"
      initialSorting={[{ id: 'name', desc: false }]}
      search={{ placeholder: t`Search primary assets...`, texts: (row) => [nameOf(row.target), targetingWay(row)] }}
      emptyState={<p className="text-default-secondary"><Trans>It covers no primary asset of the risk scope.</Trans></p>}
    />
  );
};

type StakeRow = AssetPuttingAtStake & { id: string };

export const AssetsAtStakeTable: FunctionComponent<TablesProps & { rows: ReadonlyArray<AssetPuttingAtStake> }> = ({ rows: given, nameOf, organizationId }) => {
  const rows: Array<StakeRow> = given.map((row) => ({ ...row, id: row.assetId }));
  const columns: Array<ColumnDefWithOptionsHeader<StakeRow, unknown>> = [
    {
      id: 'name',
      header: t`Primary asset`,
      size: 260,
      accessorFn: (row) => nameOf(row.assetId),
      cell: ({ row }): ReactElement => <PrimaryAssetLink id={row.original.assetId} name={nameOf(row.original.assetId)} organizationId={organizationId} />,
    },
    {
      id: 'reach',
      header: t`Reach`,
      accessorFn: (row) => reachText(row.reach, nameOf),
    },
    {
      id: 'distance',
      header: t`Distance`,
      accessorFn: (row) => row.distance,
      cell: ({ row }): ReactElement => (row.original.distance === 0 ? <EmptyValue /> : <span>{distanceText(row.original.distance)}</span>),
    },
    {
      id: 'weakest',
      header: t`Weakest link`,
      accessorFn: (row) => weakestLinkSortKey(row.weakest),
      cell: ({ row }): ReactElement => (row.original.distance === 0 ? <EmptyValue /> : <span>{weakestText(row.original)}</span>),
    },
  ];
  return (
    <div className="flex flex-col gap-3">
      <p className="txt-sub-content text-default-secondary">
        {plural(rows.length, {
          one: '# primary asset puts it at stake by stopping: a target, or a primary asset a target depends on.',
          other: '# primary assets put it at stake by stopping: its targets, and the primary assets they depend on.',
        })}
      </p>
      {rows.length > 0 && (
        <DataPageLayout
          data={rows}
          columns={columns}
          storageKey="requirement-assets-at-stake"
          search={{ placeholder: t`Search primary assets...`, texts: (row) => [nameOf(row.assetId), reachText(row.reach, nameOf)] }}
        />
      )}
    </div>
  );
};
