import { Button, Chip, Icon, Text } from '@filigran/design-system';
import type { ChipSeverity } from '@filigran/design-system';
import type { ControlAssetVerdict } from '@app/module/client';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { ControlAssetFilter } from '../control-assets-list-search';
import type { AssetToComplete } from './complete-control-asset-drawer';
import type { ControlRef } from '../types/capability';
import { InfoTooltip, TooltipHint, TooltipHintProvider } from '../../../../components/shared';
import { AssetName } from '../../../../components/shared/asset-name';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { SegmentedCounts } from '../../../../components/ui/segmented-counts';
import { useUrlListFilters } from '../../../../hooks';
import { useTRPC } from '../../../../lib';
import { assetNameText, EMPTY_VALUE, formatDate } from '../../../../utils';
import { SourceStack } from '../../../integrations/components/source-stack';
import { rowCounterparts, useCounterparts, XtmRowMarks } from '../../../xtm/xtm-counterparts';
import { controlAssetsListSearchSchema } from '../control-assets-list-search';
import { CONTROL_ASSET_FILTER_ORDER, controlAssetCounts, filterControlAssets, openaevAssetKey, toControlAssetFilter } from '../utils/control-assets-utils';
import { CompleteControlAssetDrawer } from './complete-control-asset-drawer';

const TABLE_ID = 'control-assets';

export const VERDICT_SEVERITY: Record<ControlAssetVerdict, ChipSeverity> = {
  failed: 'high',
  expired: 'medium',
  untested: 'neutral',
  passed: 'low',
};

export const verdictLabel = (verdict: ControlAssetVerdict): string => {
  switch (verdict) {
    case 'failed': return t({ message: 'Failed', context: 'control asset result' });
    case 'expired': return t({ message: 'Expired', context: 'control asset result' });
    case 'untested': return t({ message: 'Untested', context: 'control asset result' });
    case 'passed': return t({ message: 'Passed', context: 'control asset result' });
  }
};

const filterLabel = (filter: ControlAssetFilter): string => {
  if (filter === 'all') {
    return t({ message: 'All', context: 'control asset result filter' });
  }
  return filter === 'to_complete' ? t({ message: 'To complete', context: 'control asset filter' }) : verdictLabel(filter);
};

const COMPLETE_ACTION_ICON = { link: 'link-2', role: 'tag', exposure: 'earth' } as const;

const completeActionLabel = (action: AssetToComplete['toComplete']['action']): string => {
  switch (action) {
    case 'link': return t`Link to the data`;
    case 'role': return t`Choose the role`;
    case 'exposure': return t`Set the exposure`;
  }
};

/** A count of the scenarios, whose hover lists each as a link. */
const ScenarioCount = ({ scenarios }: { scenarios: ReadonlyArray<{ id: string, name: string, organizationId: string }> }): ReactNode => {
  if (scenarios.length === 0) {
    return <span className="tabular-nums text-default-secondary">0</span>;
  }
  const count = scenarios.length;
  return (
    <TooltipHint
      hint={(
        <ul className="flex flex-col gap-1">
          {scenarios.map((scenario) => (
            <li key={scenario.id}>
              <Link
                to="/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId"
                params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', organizationId: scenario.organizationId, riskScenarioId: scenario.id })}
                className="text-filigran-brand-primary underline-offset-4 hover:underline"
              >
                {scenario.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    >
      <button
        type="button"
        className="tabular-nums text-filigran-brand-primary underline decoration-dotted underline-offset-4"
        aria-label={plural(count, { one: 'Carries the data of # scenario', other: 'Carries the data of # scenarios' })}
        onClick={(event) => event.stopPropagation()}
      >
        {count}
      </button>
    </TooltipHint>
  );
};

/** A count of the asset's findings in one state, opening its Findings tab on the control and that state. */
const FindingCount = ({ supportingAssetId, count, control, state, label }: {
  supportingAssetId: string,
  /** Null for an asset whose findings all fell out of the validity: not measured, rather than none. */
  count: number | null,
  control: string,
  state: 'applicable' | 'passed',
  label: string,
}): ReactNode => (count === null || count === 0
  ? <span className="tabular-nums text-default-secondary">{count === null ? EMPTY_VALUE : 0}</span>
  : (
    <Link
      to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/findings"
      params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', supportingAssetId })}
      search={{ control, state }}
      className="tabular-nums text-filigran-brand-primary underline-offset-4 hover:underline"
      aria-label={label}
      onClick={(event) => event.stopPropagation()}
    >
      {count}
    </Link>
  ));

/**
 * Every asset a measured control covers, each with the result its findings give for the control and
 * its layers, the worst winning: the assets a counted finding is on and the untested assets carrying
 * a harvest now, decrypt later scenario's data, filtered by result through the address.
 */
export const ControlAssets = ({ capability }: { capability: ControlRef & { layers: ReadonlyArray<ControlRef> } }): ReactNode => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { organizationId } = useParams({ strict: false });
  const { filters, setFilters } = useUrlListFilters(controlAssetsListSearchSchema);
  const [completing, setCompleting] = useState<AssetToComplete | null>(null);
  const { data, isLoading, isError } = useQuery(trpc.crqIndicators.getControlAssets.queryOptions({ capabilityId: capability.id, organizationId }));
  const counterparts = useCounterparts('ASSET', (data?.assets ?? []).map((asset) => openaevAssetKey(asset.openaevEndpoint)));

  if (isError) {
    return (
      <Text variant="content-compact" role="alert" className="text-default-secondary">
        <Trans>The assets of this control could not be read. Reload the page to try again.</Trans>
      </Text>
    );
  }

  const assets = data?.assets ?? [];
  type Row = (typeof assets)[number] & { id: string };
  const counts = controlAssetCounts(assets);
  const rows: Array<Row> = filterControlAssets(assets, filters.verdict).map((asset) => ({ ...asset, id: asset.supportingAssetId }));
  const validityDays = data?.measuredValidityDays ?? null;
  const controlFilter = [capability.externalId, ...capability.layers.map((layer) => layer.externalId)].join(',');

  const columns: Array<ColumnDefWithOptionsHeader<Row, unknown>> = [
    {
      id: 'asset',
      accessorFn: (row) => assetNameText(row, t`Unnamed asset`),
      header: t`Supporting asset`,
      size: 260,
      cell: ({ row }): ReactElement => (
        <span className="flex min-w-0 items-center gap-1">
          <Link
            to="/$tenantId/{-$organizationId}/assets/$supportingAssetId"
            params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', supportingAssetId: row.original.supportingAssetId })}
            className="min-w-0 truncate text-filigran-brand-primary underline-offset-4 hover:underline"
            onClick={(event) => event.stopPropagation()}
          >
            <AssetName name={row.original.name} derivedName={row.original.derivedName} titleOnName />
          </Link>
          <XtmRowMarks counterparts={rowCounterparts('ASSET', counterparts, [openaevAssetKey(row.original.openaevEndpoint)]).filter((c) => c.product === 'openaev')} />
        </span>
      ),
    },
    {
      id: 'result',
      accessorKey: 'result',
      header: t({ message: 'Result', context: 'control asset column' }),
      size: 130,
      cell: ({ row }): ReactElement => (
        <span className="flex min-w-0 items-center gap-1">
          <Chip severity={VERDICT_SEVERITY[row.original.result]} label={verdictLabel(row.original.result)} />
          {row.original.result === 'expired' && validityDays !== null && (
            <InfoTooltip label={t`Why this result expired`}>
              {t`Its findings were last seen before the ${validityDays}-day validity of a test result set in the settings.`}
            </InfoTooltip>
          )}
        </span>
      ),
    },
    {
      id: 'lastSeenAt',
      accessorFn: (row) => row.lastSeenAt ?? undefined,
      sortUndefined: 'last',
      header: t`Last seen`,
      size: 120,
      cell: ({ row }): ReactElement => <span>{row.original.lastSeenAt === null ? EMPTY_VALUE : formatDate(row.original.lastSeenAt)}</span>,
    },
    {
      id: 'applicableFindingCount',
      accessorKey: 'applicableFindingCount',
      header: t`Applicable findings`,
      size: 150,
      cell: ({ row }): ReactElement => {
        const name = assetNameText(row.original, t`Unnamed asset`);
        return (
          <FindingCount
            supportingAssetId={row.original.supportingAssetId}
            count={row.original.result === 'expired' ? null : row.original.applicableFindingCount}
            control={controlFilter}
            state="applicable"
            label={t`The applicable findings of ${name} on this control`}
          />
        );
      },
    },
    {
      id: 'passedFindingCount',
      accessorKey: 'passedFindingCount',
      header: t`Passed findings`,
      size: 140,
      cell: ({ row }): ReactElement => {
        const name = assetNameText(row.original, t`Unnamed asset`);
        return (
          <FindingCount
            supportingAssetId={row.original.supportingAssetId}
            count={row.original.result === 'expired' ? null : row.original.passedFindingCount}
            control={controlFilter}
            state="passed"
            label={t`The passed findings of ${name} on this control`}
          />
        );
      },
    },
    {
      id: 'sources',
      header: t`Sources`,
      size: 90,
      enableSorting: false,
      cell: ({ row }): ReactElement => (row.original.sources.length === 0
        ? <span className="text-default-secondary">{EMPTY_VALUE}</span>
        : <SourceStack sources={row.original.sources} />),
    },
    {
      id: 'scenarios',
      accessorFn: (row) => row.scenarios.length,
      header: t`Scenarios`,
      size: 100,
      cell: ({ row }): ReactElement => <ScenarioCount scenarios={row.original.scenarios} />,
    },
    {
      id: 'toComplete',
      accessorFn: (row) => (row.toComplete === null ? '' : completeActionLabel(row.toComplete.action)),
      header: t({ message: 'To complete', context: 'control asset column' }),
      size: 200,
      enableSorting: false,
      cell: ({ row }): ReactElement | null => {
        const { supportingAssetId, toComplete } = row.original;
        if (toComplete === null) {
          return null;
        }
        const name = assetNameText(row.original, t`Unnamed asset`);
        return (
          <Button
            type="button"
            priority="secondary"
            size="sm"
            startIcon={<Icon name={COMPLETE_ACTION_ICON[toComplete.action]} size={16} />}
            onClick={(event) => {
              event.stopPropagation();
              setCompleting({ supportingAssetId, name, toComplete });
            }}
          >
            {completeActionLabel(toComplete.action)}
          </Button>
        );
      },
    },
  ];

  const segments = CONTROL_ASSET_FILTER_ORDER.map((filter) => ({ key: filter, label: filterLabel(filter), count: counts[filter] }));

  return (
    <TooltipHintProvider>
      <DataPageLayout
        data={rows}
        columns={columns}
        storageKey={TABLE_ID}
        isLoading={isLoading}
        search={{ placeholder: t`Search assets...`, texts: (row) => [row.name, row.derivedName] }}
        leftHeaderContent={(
          <SegmentedCounts
            segments={segments}
            value={filters.verdict}
            onChange={(key) => setFilters({ verdict: toControlAssetFilter(key) })}
            ariaLabel={t`Filter by result`}
          />
        )}
        callerFilters={{ active: filters.verdict !== 'all', onClearAll: () => setFilters({ verdict: 'all' }) }}
        onClickRow={(row) => {
          void navigate({
            to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId',
            params: (prev) => ({ tenantId: prev.tenantId!, organizationId: prev.organizationId, supportingAssetId: row.original.supportingAssetId }),
          });
        }}
        emptyState={(
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>No finding a measurement rule counts against this control is on an asset, and no harvest now, decrypt later scenario carries its data on one.</Trans>
          </Text>
        )}
      />
      <CompleteControlAssetDrawer asset={completing} onClose={() => setCompleting(null)} />
    </TooltipHintProvider>
  );
};
