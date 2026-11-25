import { Spinner } from '@filigran/design-system';
import { DataTable } from '@filigran/ui';
import type { ColumnDefWithOptionsHeader } from '@filigran/ui';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { compareText } from '@app/utils/text-fold';
import { useNavigate } from '@tanstack/react-router';
import { getSortedRowModel } from '@tanstack/react-table';
import type { FunctionComponent, ReactElement } from 'react';
import type { DownstreamHit } from '../downstream-impact-utils';
import { SectionCard } from '../../../components';
import { getDataTableI18nKey } from '../../../components/ui/data-table-i18n';
import { useTenant } from '../../../providers/tenant-provider';
import { withTextAwareSorting } from '../../../utils/table-sorting-utils';
import { downstreamImpact } from '../downstream-impact-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { requirementsAtStake } from '../primary-asset-graph-utils';
import { usePrimaryAssetChain } from '../use-primary-asset-chain';
import { RequirementsAtStakeList } from './requirements-at-stake-list';

const STRENGTH_ORDER = { critical: 0, important: 1, minor: 2, unknown: 3 } as const;

interface DownstreamImpactCardProps {
  primaryAssetId: string,
  organizationId: string,
}

type HitRow = DownstreamHit & { id: string, name: string, pathText: string };

/** Answers "if this asset stops, what is hit": the primary assets depending on it at any distance, and the requirements on them. */
export const DownstreamImpactCard: FunctionComponent<DownstreamImpactCardProps> = ({ primaryAssetId, organizationId }) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const chain = usePrimaryAssetChain(organizationId);
  const title = t`If this asset stops`;

  if (chain === null) {
    return (
      <SectionCard title={title}>
        <div className="flex justify-center p-6"><Spinner /></div>
      </SectionCard>
    );
  }

  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const nameOf = (assetId: string): string => names.get(assetId) ?? '';
  const rows: Array<HitRow> = downstreamImpact(chain.links, primaryAssetId)
    .map((hit) => ({ ...hit, id: hit.assetId, name: nameOf(hit.assetId), pathText: hit.path.map(nameOf).join(' → ') }))
    .sort((first, second) => first.distance - second.distance || compareText(first.name, second.name));
  const atStake = requirementsAtStake(chain.model, primaryAssetId);

  const columns: Array<ColumnDefWithOptionsHeader<HitRow, unknown>> = [
    {
      id: 'asset',
      header: t`Primary asset`,
      accessorFn: (row) => row.name,
      size: 220,
      cell: ({ row }): ReactElement => <span className="font-medium">{row.original.name}</span>,
    },
    {
      id: 'distance',
      header: t`Distance`,
      accessorFn: (row) => row.distance,
      size: 100,
      cell: ({ row }): ReactElement => <span>{plural(row.original.distance, { one: '# link', other: '# links' })}</span>,
    },
    {
      id: 'path',
      header: t`Path`,
      accessorFn: (row) => row.pathText,
      size: 420,
      enableSorting: false,
      cell: ({ row }): ReactElement => <span className="text-default-secondary">{row.original.pathText}</span>,
    },
    {
      id: 'weakest',
      header: t`Weakest link`,
      accessorFn: (row) => STRENGTH_ORDER[row.weakest],
      size: 140,
      cell: ({ row }): ReactElement => <span>{getLinkStrengthLabel(row.original.weakest)}</span>,
    },
  ];

  return (
    <SectionCard title={title}>
      <div className="flex flex-col gap-4">
        <p className="txt-sub-content text-default-secondary">
          {plural(rows.length, {
            one: '# primary asset depends on this one, directly or through others.',
            other: '# primary assets depend on this one, directly or through others.',
          })}
        </p>
        {rows.length > 0 && (
          <DataTable
            i18nKey={getDataTableI18nKey()}
            data={rows}
            columns={withTextAwareSorting(columns)}
            tableOptions={{ getSortedRowModel: getSortedRowModel() }}
            onClickRow={({ original }) => {
              void navigate({
                to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/dependencies',
                params: { tenantId, organizationId, primaryAssetId: original.assetId },
              });
            }}
          />
        )}
        <div className="flex flex-col gap-2">
          <span className="txt-category text-default-primary"><Trans>Requirements at stake</Trans></span>
          <RequirementsAtStakeList entries={atStake} nameOf={nameOf} />
        </div>
      </div>
    </SectionCard>
  );
};
