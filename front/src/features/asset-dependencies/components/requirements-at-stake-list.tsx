import { Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { BreakingScenario } from '../../requirements/requirements-graph-utils';
import type { ChainedRequirement, DownstreamHit } from '../downstream-impact-utils';
import type { RequirementAtStake } from '../primary-asset-graph-utils';
import { TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTenant } from '../../../providers/tenant-provider';
import { formatList } from '../../../utils/format-list';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { chainRequirements } from '../downstream-impact-utils';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';
import { criteriaText, distanceText, reachText, weakestText } from '../requirement-layer-labels';
import { weakestLinkSortKey } from '../stake-table-utils';

interface RequirementsAtStakeListProps {
  entries: Array<RequirementAtStake>,
  nameOf: (assetId: string) => string,
  brokenBy: ReadonlyMap<string, ReadonlyArray<BreakingScenario>>,
  organizationId: string,
  /** The outage's walk, which gives each requirement its distance and weakest link. */
  hits: ReadonlyArray<DownstreamHit>,
}

type StakeRow = ChainedRequirement & { id: string };

/** What an outage of the asset puts at stake, not what it breaks: the criteria let the reader judge. */
export const RequirementsAtStakeList: FunctionComponent<RequirementsAtStakeListProps> = ({ entries, nameOf, brokenBy, organizationId, hits }) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const rows: Array<StakeRow> = chainRequirements(entries, hits).map((entry) => ({ ...entry, id: entry.node.id }));
  const scenarioNames = (row: StakeRow): string => formatList((brokenBy.get(row.id) ?? []).map((scenario) => scenario.name));

  const columns: Array<ColumnDefWithOptionsHeader<StakeRow, unknown>> = [
    {
      id: 'name',
      header: t`Requirement`,
      size: 260,
      accessorFn: (row) => row.node.requirement.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.node.requirement.name} className="font-medium" />,
    },
    {
      id: 'status',
      header: t`Status`,
      size: 90,
      accessorFn: (row) => (row.node.broken ? 0 : 1),
      cell: ({ row }): ReactElement => (row.original.node.broken
        ? <Chip label={t`Broken`} severity="critical" />
        : <Chip label={t`At stake`} severity="neutral" />),
    },
    {
      id: 'brokenBy',
      header: t`Broken by`,
      size: 130,
      accessorFn: scenarioNames,
      cell: ({ row }): ReactElement => (row.original.node.broken ? <CutText value={scenarioNames(row.original)} /> : <EmptyValue />),
    },
    {
      id: 'interestedParty',
      header: t`Interested party`,
      size: 120,
      accessorFn: (row) => interestedPartiesText(row.node.requirement.interestedParties),
      cell: ({ row }): ReactElement => <CutText value={interestedPartiesText(row.original.node.requirement.interestedParties)} />,
    },
    {
      id: 'reach',
      header: t`Reach`,
      size: 140,
      accessorFn: (row) => reachText(row.reach, nameOf),
      cell: ({ row }): ReactElement => <CutText value={reachText(row.original.reach, nameOf)} />,
    },
    {
      id: 'distance',
      header: t`Distance`,
      size: 70,
      accessorFn: (row) => row.distance,
      cell: ({ row }): ReactElement => (row.original.distance === 0 ? <EmptyValue /> : <span>{distanceText(row.original.distance)}</span>),
    },
    {
      id: 'weakest',
      header: t`Weakest link`,
      size: 90,
      accessorFn: (row) => weakestLinkSortKey(row.weakest),
      cell: ({ row }): ReactElement => (row.original.distance === 0 ? <EmptyValue /> : <span>{weakestText(row.original)}</span>),
    },
    {
      id: 'criteria',
      header: t`Protects`,
      size: 190,
      accessorFn: (row) => criteriaText(row.node.criteria),
      cell: ({ row }): ReactElement => (
        <div className="flex gap-1">
          {row.original.node.criteria.map((criterion) => <Chip key={criterion} label={securityCriterionLabel(criterion)} />)}
        </div>
      ),
    },
  ];

  return (
    <TooltipHintProvider>
      <DataPageLayout
        data={rows}
        columns={columns}
        storageKey="requirements-at-stake"
        fixedColumnWidths
        onClickRow={({ original }) => {
          void navigate({
            to: '/$tenantId/{-$organizationId}/requirements/$requirementId',
            params: { tenantId, organizationId, requirementId: original.id },
          });
        }}
        search={{
          placeholder: t`Search requirements...`,
          texts: (row) => [row.node.requirement.name, interestedPartiesText(row.node.requirement.interestedParties), reachText(row.reach, nameOf), criteriaText(row.node.criteria), scenarioNames(row)],
        }}
        emptyState={(
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>No requirement covers this asset or the assets depending on it.</Trans>
          </Text>
        )}
      />
    </TooltipHintProvider>
  );
};
