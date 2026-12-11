import { Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { AssetCategory } from '@app/module/client';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { FindingScoreBreakdown } from '../../finding-score';
import type { ControlScoreReading, DeclaredControl } from '../finding-controls-utils';
import { ControlIdPill, CutText, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { cn } from '../../../utils';
import { coverageLabel } from '../../controls/capability/ui/coverage-label';
import { strengthLabel } from '../../controls/capability/ui/strength-label';
import { StrengthCells } from '../../finding-score';
import { ProtectingControlDrawer } from '../../supporting-assets/components/protecting-control-drawer';
import { coverageCellsFilled, strengthCellsFilled } from '../../supporting-assets/protected-by-utils';
import { controlScoreReading, controlsStandingOnFinding } from '../finding-controls-utils';
import { DossierCard } from './dossier-card';
import { UncoveredTechniquesCard } from './uncovered-techniques-card';
import { useAssetControlDrawer } from './use-asset-control-drawer';

type TechniqueTest = FindingScoreBreakdown['columns']['techniqueTests'][number];

type ControlRow = DeclaredControl & { id: string };

const LevelCell: FunctionComponent<{ filled: number, label: string, struckDown: boolean }> = ({ filled, label, struckDown }) => (
  <span className="flex items-center gap-2">
    <StrengthCells filled={filled} struckDown={struckDown} large />
    <Text as="span" variant="content-compact" className={cn(struckDown && 'text-default-secondary line-through')}>{label}</Text>
  </span>
);

const SCORE_READING_CHIPS: Record<ControlScoreReading, () => ReactElement> = {
  'counted': () => <Chip severity="low" label={t`Counted`} />,
  'earns-nothing': () => <Chip label={t`Earns nothing here`} />,
  'struck-down': () => <Chip severity="critical" label={t`Struck down by a test`} />,
};

const controlColumns = (): Array<ColumnDefWithOptionsHeader<ControlRow, unknown>> => [
  {
    id: 'externalId',
    header: t`ID`,
    size: 110,
    cell: ({ row }): ReactElement => <ControlIdPill externalId={row.original.externalId} />,
  },
  {
    id: 'name',
    header: t`Control`,
    size: 300,
    cell: ({ row }): ReactElement => <CutText value={row.original.name} className="font-medium" />,
  },
  {
    id: 'strength',
    header: t`Strength`,
    size: 180,
    cell: ({ row }): ReactElement => (
      <LevelCell
        filled={strengthCellsFilled(row.original.strengthRung)}
        label={strengthLabel(row.original.strengthRung)}
        struckDown={row.original.knockedDownHere}
      />
    ),
  },
  {
    id: 'coverage',
    header: t`Coverage`,
    size: 180,
    cell: ({ row }): ReactElement => (
      <LevelCell
        filled={coverageCellsFilled(row.original.coverageBucket)}
        label={coverageLabel(row.original.coverageBucket)}
        struckDown={row.original.knockedDownHere}
      />
    ),
  },
  {
    id: 'techniques',
    header: t`Techniques`,
    size: 110,
    cell: ({ row }): ReactElement => <span className="tabular-nums">{row.original.standsOn.length}</span>,
  },
  {
    id: 'score',
    header: t`In the score`,
    size: 200,
    cell: ({ row }): ReactElement => SCORE_READING_CHIPS[controlScoreReading(row.original)](),
  },
];

interface FindingControlsCardProps {
  mitigations: FindingScoreBreakdown['columns']['mitigations'],
  techniqueTests: Array<TechniqueTest>,
  uncoveredTechniqueExternalIds: Array<string>,
  categoryId: AssetCategory,
  tenantId: string,
  supportingAssetId: string,
}

/**
 * The controls standing on this finding. A vulnerability scan runs no control, so what a run said
 * is per technique and read in a control's drawer, never a property of the control on this tab.
 *
 * A control the engine credits nothing is marked rather than left out: it does stand there, and
 * the tab must not assert that it holds the score up where the score says it does not.
 */
export const FindingControlsCard: FunctionComponent<FindingControlsCardProps> = ({
  mitigations,
  techniqueTests,
  uncoveredTechniqueExternalIds,
  categoryId,
  tenantId,
  supportingAssetId,
}) => {
  const { listedIds, open, drawer } = useAssetControlDrawer(supportingAssetId);
  const controls = controlsStandingOnFinding(mitigations).map((control) => ({ ...control, id: control.capabilityId }));
  const uncovered = new Set(uncoveredTechniqueExternalIds);
  const gaps = techniqueTests.filter((test) => uncovered.has(test.externalId));

  return (
    <TooltipHintProvider>
      <div className="flex flex-col gap-5">
        <DossierCard label={t`Controls standing on this finding`}>
          <DataPageLayout
            data={controls}
            columns={controlColumns()}
            storageKey="finding-controls"
            enableSorting={false}
            hidePagination
            fixedColumnWidths
            onClickRow={({ original }) => {
              if (listedIds.has(original.capabilityId)) {
                open(original.capabilityId);
              }
            }}
          />
          {controls.length === 0 && (
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>
                No control protecting this asset's family stands against the techniques this finding
                puts in reach.
              </Trans>
            </Text>
          )}
        </DossierCard>
        {gaps.length > 0 && (
          <UncoveredTechniquesCard techniques={gaps} tenantId={tenantId} categoryId={categoryId} />
        )}
      </div>
      <ProtectingControlDrawer {...drawer} tenantId={tenantId} />
    </TooltipHintProvider>
  );
};
