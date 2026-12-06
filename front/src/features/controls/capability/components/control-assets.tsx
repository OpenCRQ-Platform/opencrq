import { Button, Chip, Icon, Text } from '@filigran/design-system';
import type { ChipSeverity } from '@filigran/design-system';
import type { ControlAssetVerdict } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { ControlAssetFilter } from '../control-assets-list-search';
import type { AssetToComplete } from './complete-control-asset-drawer';
import { InfoTooltip, TooltipHint, TooltipHintProvider } from '../../../../components/shared';
import { AssetName } from '../../../../components/shared/asset-name';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { SegmentedCounts } from '../../../../components/ui/segmented-counts';
import { useUrlListFilters } from '../../../../hooks';
import { useTRPC } from '../../../../lib';
import { assetNameText, checkVerdictTestLink, EMPTY_VALUE, formatDate, openaevLink } from '../../../../utils';
import { misconfigurationLabel } from '../../../finding-detail/misconfiguration-vocabulary';
import { checkVerdictTestedByLabel, ExternalLink, MisconfigurationCount } from '../../../supporting-assets/components/check-verdict-source';
import { controlAssetsListSearchSchema } from '../control-assets-list-search';
import { useOpenaevConnector } from '../hooks/use-capability-validation';
import { CONTROL_ASSET_FILTER_ORDER, controlAssetCounts, filterControlAssets, toControlAssetFilter } from '../utils/control-assets-utils';
import { CompleteControlAssetDrawer } from './complete-control-asset-drawer';

const TABLE_ID = 'control-assets';

const VERDICT_SEVERITY: Record<ControlAssetVerdict, ChipSeverity> = {
  failed: 'high',
  expired: 'medium',
  untested: 'neutral',
  passed: 'low',
};

const verdictLabel = (verdict: ControlAssetVerdict): string => {
  switch (verdict) {
    case 'failed': return t({ message: 'Failed', context: 'control asset verdict' });
    case 'expired': return t({ message: 'Expired', context: 'control asset verdict' });
    case 'untested': return t({ message: 'Untested', context: 'control asset verdict' });
    case 'passed': return t({ message: 'Passed', context: 'control asset verdict' });
  }
};

const filterLabel = (filter: ControlAssetFilter): string => {
  switch (filter) {
    case 'all': return t({ message: 'All', context: 'control asset verdict filter' });
    case 'to_complete': return t({ message: 'To complete', context: 'control asset filter' });
    default: return verdictLabel(filter);
  }
};

const COMPLETE_ACTION_ICON = { link: 'link-2', role: 'tag', exposure: 'earth' } as const;

const completeActionLabel = (action: AssetToComplete['toComplete']['action']): string => {
  switch (action) {
    case 'link': return t`Link to the data`;
    case 'role': return t`Choose the role`;
    case 'exposure': return t`Set the exposure`;
  }
};

const ScenarioNames = ({ names }: { names: ReadonlyArray<string> }): ReactNode => {
  if (names.length === 0) {
    return <span className="text-default-secondary">{EMPTY_VALUE}</span>;
  }
  return (
    <TooltipHint hint={<ul>{names.map((name, index) => <li key={`${name}:${index}`}>{name}</li>)}</ul>}>
      <span className="block min-w-0 truncate">{names.join(', ')}</span>
    </TooltipHint>
  );
};

/**
 * Every asset a measured control covers, with what its tests said: the assets its control points and
 * one-off tests reached, and the untested assets carrying a harvest now, decrypt later scenario's
 * data, filtered by verdict through the address.
 */
export const ControlAssets = ({ capabilityId }: { capabilityId: string }): ReactNode => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { organizationId } = useParams({ strict: false });
  const { url: openaevUrl } = useOpenaevConnector();
  const { filters, setFilters } = useUrlListFilters(controlAssetsListSearchSchema);
  const [completing, setCompleting] = useState<AssetToComplete | null>(null);
  const { data, isLoading, isError } = useQuery(trpc.crqIndicators.getControlAssets.queryOptions({ capabilityId, organizationId }));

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

  const columns: Array<ColumnDefWithOptionsHeader<Row, unknown>> = [
    {
      id: 'asset',
      accessorFn: (row) => assetNameText(row, t`Unnamed asset`),
      header: t`Supporting asset`,
      size: 240,
      cell: ({ row }): ReactElement => <AssetName name={row.original.name} derivedName={row.original.derivedName} className="block min-w-0 truncate" />,
    },
    {
      id: 'verdict',
      accessorKey: 'verdict',
      header: t`Verdict`,
      size: 140,
      cell: ({ row }): ReactElement => (
        <span className="flex min-w-0 items-center gap-1">
          <Chip severity={VERDICT_SEVERITY[row.original.verdict]} label={verdictLabel(row.original.verdict)} />
          {row.original.verdict === 'expired' && validityDays !== null && (
            <InfoTooltip label={t`Why this verdict expired`}>
              {t`This verdict is older than the ${validityDays}-day validity of a test result set in the settings.`}
            </InfoTooltip>
          )}
        </span>
      ),
    },
    {
      id: 'checkedAt',
      accessorFn: (row) => row.test?.checkedAt ?? '',
      header: t`Checked on`,
      size: 130,
      cell: ({ row }): ReactElement => <span>{row.original.test === null ? EMPTY_VALUE : formatDate(row.original.test.checkedAt)}</span>,
    },
    {
      id: 'source',
      accessorFn: (row) => (row.test === null ? '' : checkVerdictTestedByLabel(row.test)),
      header: t`Source`,
      size: 220,
      cell: ({ row }): ReactElement => {
        const { test } = row.original;
        if (test === null) {
          return <span className="text-default-secondary">{EMPTY_VALUE}</span>;
        }
        const label = checkVerdictTestedByLabel(test);
        const href = checkVerdictTestLink(openaevUrl, test);
        return href === null
          ? <span className="block min-w-0 truncate">{label}</span>
          : <ExternalLink href={href} label={t`Open the test of ${label} in OpenAEV`}><span className="min-w-0 truncate">{label}</span></ExternalLink>;
      },
    },
    {
      id: 'misconfigurations',
      accessorFn: (row) => row.misconfigurations.length,
      header: t`Misconfigurations`,
      size: 150,
      cell: ({ row }): ReactElement => (
        <MisconfigurationCount labels={row.original.misconfigurations.map(({ kind, port }) => misconfigurationLabel(kind, port))} />
      ),
    },
    {
      id: 'scenarios',
      accessorFn: (row) => row.scenarios.map((scenario) => scenario.name).join(', '),
      header: t`Carries the data of`,
      size: 280,
      cell: ({ row }): ReactElement => <ScenarioNames names={row.original.scenarios.map((scenario) => scenario.name)} />,
    },
    {
      id: 'toComplete',
      accessorFn: (row) => (row.toComplete === null ? '' : completeActionLabel(row.toComplete.action)),
      header: t({ message: 'To complete', context: 'control asset column' }),
      size: 220,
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
    {
      id: 'openaev',
      header: '',
      size: 56,
      enableSorting: false,
      cell: ({ row }): ReactElement | null => {
        const endpoint = row.original.openaevEndpoint;
        const href = endpoint === null ? null : openaevLink(openaevUrl, endpoint.openaevTenantId, { kind: 'endpoint', assetId: endpoint.assetId });
        const name = assetNameText(row.original, t`Unnamed asset`);
        return href === null ? null : <ExternalLink href={href} label={t`Open ${name} in OpenAEV`}>{null}</ExternalLink>;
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
            ariaLabel={t`Filter by verdict`}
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
            <Trans>No OpenAEV test has reached an asset for this control, and no harvest now, decrypt later scenario carries its data on one.</Trans>
          </Text>
        )}
      />
      <CompleteControlAssetDrawer asset={completing} onClose={() => setCompleting(null)} />
    </TooltipHintProvider>
  );
};
