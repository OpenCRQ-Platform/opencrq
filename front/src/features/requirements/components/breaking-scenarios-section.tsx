import { Chip, Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { SectionView } from '../../primary-assets/primary-asset-page-list-search';
import type { RequirementsGraphModel } from '../requirements-graph-utils';
import type { BreakingScenarioRow } from '../requirement-page-utils';
import { TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTenant } from '../../../providers/tenant-provider';
import { formatDollar } from '../../../utils/format-currency';
import { formatList } from '../../../utils/format-list';
import { ChainGraphCard } from '../../primary-assets/components/chain-graph-card';
import { PrimaryAssetSection } from '../../primary-assets/components/primary-asset-section';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';

interface BreakingScenariosSectionProps {
  title: string,
  organizationId: string,
  /** `undefined` while the scenarios load. */
  rows: ReadonlyArray<BreakingScenarioRow> | undefined,
  /** The names of the requirements a row breaks, for a page listing several. Without it the row says what the scenario targets. */
  brokenText?: (row: BreakingScenarioRow) => string,
  nameOf: (assetId: string) => string,
  graphModel: RequirementsGraphModel | null,
  arrowsLegend: string,
  emptyText: string,
  storageKey: string,
  /** The node the page is about, by its graph id. */
  markedNodeId?: string,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
}

/** The risk scenarios breaking one or several requirements: one targeting a covered primary asset whose outcome reaches a protected criterion. */
export const BreakingScenariosSection: FunctionComponent<BreakingScenariosSectionProps> = ({
  title,
  organizationId,
  rows,
  brokenText,
  nameOf,
  graphModel,
  arrowsLegend,
  emptyText,
  storageKey,
  markedNodeId,
  view,
  onViewChange,
}) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const targetsText = (row: BreakingScenarioRow): string => formatList(row.scenario.primaryAssetIds.map(nameOf).filter((name) => name !== ''));
  const criteriaText = (row: BreakingScenarioRow): string => formatList(row.scenario.reachedCriteria.map(securityCriterionLabel));

  const columns: Array<ColumnDefWithOptionsHeader<BreakingScenarioRow, unknown>> = [
    {
      id: 'name',
      header: t`Risk scenario`,
      size: 260,
      accessorFn: (row) => row.scenario.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.scenario.name} className="font-medium" />,
    },
    brokenText === undefined
      ? {
        id: 'targets',
        header: t`Targets`,
        size: 240,
        accessorFn: targetsText,
        cell: ({ row }): ReactElement => <CutText value={targetsText(row.original)} />,
      }
      : {
        id: 'breaks',
        header: t`Breaks`,
        size: 280,
        accessorFn: brokenText,
        cell: ({ row }): ReactElement => <CutText value={brokenText(row.original)} />,
      },
    {
      id: 'outcome',
      header: t`Attack outcome`,
      size: 170,
      accessorFn: (row) => row.scenario.attackOutcome.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.scenario.attackOutcome.name} />,
    },
    {
      id: 'criteria',
      header: t`Criteria reached`,
      size: 260,
      accessorFn: criteriaText,
      cell: ({ row }): ReactElement => (
        <div className="flex gap-1">
          {row.original.scenario.reachedCriteria.map((criterion) => <Chip key={criterion} label={securityCriterionLabel(criterion)} />)}
        </div>
      ),
    },
    {
      id: 'annualLoss',
      header: t`Annual loss`,
      size: 120,
      accessorFn: (row) => row.scenario.annualLoss ?? -1,
      cell: ({ row }): ReactElement => (row.original.scenario.annualLoss === null
        ? <EmptyValue />
        : <span className="tabular-nums">{formatDollar(row.original.scenario.annualLoss)}</span>),
    },
  ];

  return (
    <PrimaryAssetSection title={title} view={view} onViewChange={onViewChange}>
      {view === 'list' && (
        <Paper>
          <TooltipHintProvider>
            <DataPageLayout
              data={[...(rows ?? [])]}
              columns={columns}
              storageKey={storageKey}
              fixedColumnWidths
              isLoading={rows === undefined}
              initialSorting={[{ id: 'annualLoss', desc: true }]}
              onClickRow={({ original }) => {
                void navigate({
                  to: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId',
                  params: { tenantId, organizationId, riskScenarioId: original.id },
                });
              }}
              search={{
                placeholder: t`Search risk scenarios...`,
                texts: (row) => [row.scenario.name, brokenText?.(row) ?? targetsText(row), row.scenario.attackOutcome.name, criteriaText(row)],
              }}
              emptyState={<Text variant="content-compact" className="text-default-secondary">{emptyText}</Text>}
            />
          </TooltipHintProvider>
        </Paper>
      )}
      {view === 'graph' && (
        <ChainGraphCard
          instanceKey={storageKey}
          markedNodeId={markedNodeId}
          organizationId={organizationId}
          model={graphModel}
          arrowsLegend={arrowsLegend}
          emptyState={<p className="text-default-secondary">{emptyText}</p>}
        />
      )}
    </PrimaryAssetSection>
  );
};
