import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { RequirementGraphLink } from '../../asset-dependencies/primary-asset-graph-utils';
import type { AssetPuttingAtStake } from '../requirement-reach-utils';
import { TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTenant } from '../../../providers/tenant-provider';
import { distanceText, reachText, targetingWay, weakestText } from '../../asset-dependencies/requirement-layer-labels';
import { weakestLinkSortKey } from '../../asset-dependencies/stake-table-utils';

interface TablesProps {
  nameOf: (assetId: string) => string,
  organizationId: string,
}

const useOpenPrimaryAsset = (organizationId: string): ((primaryAssetId: string) => void) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  return (primaryAssetId) => {
    void navigate({
      to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId',
      params: { tenantId, organizationId, primaryAssetId },
    });
  };
};

export const RequirementTargetsTable: FunctionComponent<TablesProps & { targets: ReadonlyArray<RequirementGraphLink> }> = ({ targets, nameOf, organizationId }) => {
  const open = useOpenPrimaryAsset(organizationId);
  const rows = [...targets];
  const columns: Array<ColumnDefWithOptionsHeader<RequirementGraphLink, unknown>> = [
    {
      id: 'name',
      header: t`Primary asset`,
      size: 260,
      accessorFn: (row) => nameOf(row.target),
      cell: ({ row }): ReactElement => <CutText value={nameOf(row.original.target)} className="font-medium" />,
    },
    {
      id: 'targeted',
      header: t`Targeted`,
      size: 240,
      accessorFn: (row) => targetingWay(row),
      cell: ({ row }): ReactElement => <CutText value={targetingWay(row.original)} />,
    },
  ];
  return (
    <TooltipHintProvider>
      <DataPageLayout
        data={rows}
        columns={columns}
        storageKey="requirement-targets"
        fixedColumnWidths
        initialSorting={[{ id: 'name', desc: false }]}
        onClickRow={({ original }) => open(original.target)}
        search={{ placeholder: t`Search primary assets...`, texts: (row) => [nameOf(row.target), targetingWay(row)] }}
        emptyState={<p className="text-default-secondary"><Trans>It covers no primary asset of the risk scope.</Trans></p>}
      />
    </TooltipHintProvider>
  );
};

type StakeRow = AssetPuttingAtStake & { id: string };

export const AssetsAtStakeTable: FunctionComponent<TablesProps & { rows: ReadonlyArray<AssetPuttingAtStake> }> = ({ rows: given, nameOf, organizationId }) => {
  const open = useOpenPrimaryAsset(organizationId);
  const rows: Array<StakeRow> = given.map((row) => ({ ...row, id: row.assetId }));
  const columns: Array<ColumnDefWithOptionsHeader<StakeRow, unknown>> = [
    {
      id: 'name',
      header: t`Primary asset`,
      size: 360,
      accessorFn: (row) => nameOf(row.assetId),
      cell: ({ row }): ReactElement => <CutText value={nameOf(row.original.assetId)} className="font-medium" />,
    },
    {
      id: 'reach',
      header: t`Reach`,
      size: 360,
      accessorFn: (row) => reachText(row.reach, nameOf),
      cell: ({ row }): ReactElement => <CutText value={reachText(row.original.reach, nameOf)} />,
    },
    {
      id: 'distance',
      header: t`Distance`,
      size: 120,
      accessorFn: (row) => row.distance,
      cell: ({ row }): ReactElement => (row.original.distance === 0 ? <EmptyValue /> : <span>{distanceText(row.original.distance)}</span>),
    },
    {
      id: 'weakest',
      header: t`Weakest link`,
      size: 150,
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
        <TooltipHintProvider>
          <DataPageLayout
            data={rows}
            columns={columns}
            storageKey="requirement-assets-at-stake"
            fixedColumnWidths
            onClickRow={({ original }) => open(original.assetId)}
            search={{ placeholder: t`Search primary assets...`, texts: (row) => [nameOf(row.assetId), reachText(row.reach, nameOf)] }}
          />
        </TooltipHintProvider>
      )}
    </div>
  );
};
